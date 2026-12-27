/// <reference types="node" />
// @vitest-environment jsdom
import * as React from 'react'
import * as jsxRuntime from 'react/jsx-runtime'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import { apply } from '../src/client/index.tsx'
import { DeletedTurnContribution } from '../src/client/DeletedTurnMarker.tsx'
import { latestPromptId, PromptEditActionMount, withLatestPrompt, withPromptEditButton } from '../src/client/prompt-edit-placement.tsx'
import { PromptResendAction, type PromptResendActionProps } from '../src/client/PromptResendAction.tsx'
import { zh } from '../src/client/locales.ts'

vi.mock('@deepseek-ai/dsh-client-ui-primitives/client', () => ({
  IconTrashOutlineRegular: () => <span />,
  Button: ({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => <button {...props}>{children}</button>,
  Tooltip: ({ children }: { children: React.ReactNode }) => children,
  Modal: () => null,
}))
afterEach(cleanup)

const enabled = Boolean(process.env.DSH_NODE_EXECUTABLE && process.env.DSH_INSTALL_DIR?.includes('app.asar'))
describe.skipIf(!enabled)('installed DSH client runtime', () => {
  const output = resolve('.scratch/installed-client-runtime')
  let SlotCore: any
  let UserMessageNodeView: React.ComponentType<any>
  beforeAll(() => {
    execFileSync(process.env.DSH_NODE_EXECUTABLE!, [resolve('tests/client-runtime-fixture.cjs'), output], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: 'inherit',
    })
    const { devDependencies } = JSON.parse(readFileSync(resolve('package.json'), 'utf8'))
    expect(JSON.parse(readFileSync(resolve(output, 'version.json'), 'utf8')).version)
      .toBe(devDependencies['@deepseek-ai/dsh-client-ui-conversation'])
    const load = (name: string) => {
      const exports: Record<string, unknown> = {}
      runInNewContext(readFileSync(resolve(output, name + '.cjs'), 'utf8'), {
        exports, queueMicrotask, require: (id: string) => {
          if (id === 'react') return React
          if (id === 'react/jsx-runtime') return jsxRuntime
          if (id.endsWith('.css')) return { default: {} }
          if (id === './MessageIconActions.tsx') return { MessageIconActions: ({ text, extraActions }: any) =>
            <div data-testid="official-actions">{extraActions}<button aria-label="copy">{text}</button></div> }
          if (id === '@deepseek-ai/dsh-client-ui-primitives/client') return {}
          if (id === './CommandStatusRow.tsx') return {}
          if (id === './CompactionItem.tsx') return {}
          if (id === './ContextInjectionRow.tsx') return {}
          throw new Error('Unexpected runtime dependency: ' + id)
        },
      })
      return exports
    }
    SlotCore = load('slots').SlotCore
    UserMessageNodeView = load('user').UserMessageNodeView as typeof UserMessageNodeView
  })

  it('registers list contributions and factories on the real SlotCore and restores wrappers', () => {
    const core = new SlotCore()
    core.register({ name: 'root', children: {
      'conversation.view': { kind: 'list', scope: 'session' },
      'conversation.chat.node': { kind: 'keyed', scope: 'session' },
      'conversation.chat.assistant-actions': { kind: 'list', scope: 'session' },
      'conversation.chat.user-actions': { kind: 'list', scope: 'session' },
      'conversation.chat.turnTail': { kind: 'list', scope: 'session' },
      'conversation.input.right': { kind: 'list', scope: 'session' },
    } }, () => null)
    const original = () => null
    core.register({ name: 'conversation.view', id: 'chat' }, original)
    core.register({ name: 'conversation.chat.node', key: 'user' }, original)
    const effects: Array<() => void> = []
    core.inject = (_name: string, setup: () => () => void) => setup()
    apply({ slots: core, locale: { register: () => () => {} }, uiConversation: { events: { register: () => () => {} } },
      effect: setup => { const dispose = setup(); if (dispose) effects.push(dispose) } })
    expect(core.entries('conversation.chat.turnTail')[0].select).toBeUndefined()
    expect(core.entries('conversation.chat.turnTail')[0].component).toBe(DeletedTurnContribution)
    expect(core.entries('conversation.chat.user-actions')[0].component).toBe(PromptEditActionMount)
    expect(core.entries('conversation.view')[0].component).not.toBe(original)
    effects.reverse().forEach(dispose => dispose())
    expect(core.entries('conversation.view')[0].component).toBe(original)
    expect(core.entries('conversation.chat.node')[0].component).toBe(original)
  })

  it('uses durable identity and official actions through factory/list roots; cancel and send stay inline', async () => {
    const node = { id: 'context-id', key: 'user:context-id', kind: 'user', data: {
      messageId: 'durable-id', content: [{ type: 'text', text: 'original' }], time: 1,
    } }
    const snapshot = { order: [node.key], nodes: new Map([[node.key, node]]), timeline: { turns: new Map() } }
    expect(latestPromptId(snapshot)).toBe('durable-id')
    expect(latestPromptId({ ...snapshot, nodes: new Map([[node.key, { ...node, data: {} }]]) })).toBeNull()
    const User = withPromptEditButton(UserMessageNodeView, true)
    const Chat = withLatestPrompt(() => <User node={node} t={(key: string) => key} loadImage={() => {}}
      renderSlotChain={() => null}
      renderSlot={(_name: string, owner: any) => <div data-slot-item="prompt-edit" style={{ display: 'contents' }}><PromptEditActionMount {...owner} /></div>}
      renderFactorySlot={(_name: string, owner: any) => <div data-slot-factory="conversation.chat.user.content" style={{ display: 'contents' }}>{owner.content.text}</div>} />)
    const prompt = { messageId: 'durable-id' as any, seq: 5, text: 'original', attachmentCount: 0 }
    const resend = vi.fn(async () => ({ ok: true as const, value: { ...prompt, submitted: true as const } }))
    render(<Chat useChat={select => select(snapshot)} renderFactorySlot={(_name: string, props: any) =>
      <div data-slot-factory="conversation-controls.prompt-edit" style={{ display: 'contents' }}><PromptResendAction {...props as PromptResendActionProps}
        useSession={select => select({ running: false, subagent: null })} t={key => zh[key]}
        loadPrompt={async () => ({ ok: true, value: prompt })} resendPrompt={resend} /></div>} />)
    fireEvent.click(screen.getByRole('button', { name: '修改' }))
    await waitFor(() => expect(screen.getByRole('textbox')).toHaveProperty('value', 'original'))
    expect(screen.getByRole('textbox').closest('[data-prompt-editor-mount]')).not.toBeNull()
    expect(screen.queryByRole('button', { name: 'copy' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '取消' }))
    expect(screen.getByRole('button', { name: 'copy' })).toBeTruthy()
    expect(resend).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '修改' }))
    await waitFor(() => expect(screen.getByRole('textbox')).toBeTruthy())
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'edited' } })
    fireEvent.click(screen.getByRole('button', { name: '发送' }))
    await waitFor(() => expect(resend).toHaveBeenCalledExactlyOnceWith('durable-id', 5, 'edited'))
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull())
  })

  it('renders ordinary turn-tail list props without matched and observes a newly deleted turn', () => {
    const turn = { turn: 2, data: new Map() }
    const props = { turn, useChat: (select: any) => select({ timeline: { turns: new Map([[2, turn]]) } }) }
    const { container, rerender } = render(<div data-chat-flow-kind="turn-tail"><div data-turn-tail="2"><DeletedTurnContribution {...props} /></div></div>)
    expect(container.querySelector('[data-dsh-deleted-turn]')).toBeNull()
    turn.data.set('turn-delete', { hidden: true, turn: 2 })
    rerender(<div data-chat-flow-kind="turn-tail"><div data-turn-tail="2"><DeletedTurnContribution {...props} /></div></div>)
    expect(container.querySelector('[data-dsh-deleted-turn="2"]')).not.toBeNull()
    expect((container.firstElementChild as HTMLElement).hidden).toBe(true)
  })
})
