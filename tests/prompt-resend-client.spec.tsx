// @vitest-environment jsdom
import { createElement, type ReactNode } from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MessageId } from '@deepseek-ai/dsh-llm'
import { PromptResendAction, type PromptResendActionProps, type PromptResendResponse } from '../src/client/PromptResendAction.tsx'
import { latestPromptId, withLatestPrompt, withPromptEditButton, installPromptEditPlacement, PromptEditButtonMount } from '../src/client/prompt-edit-placement.tsx'
import type { NavigationViewProps } from '../src/client/turn-navigation.tsx'
import { zh } from '../src/client/locales.ts'
import { apply } from '../src/client/index.tsx'
import type { ClientContext } from '../src/client/context.ts'
import { turnDeletionDefinition } from '../src/client/turn-deletion.ts'

vi.mock('@deepseek-ai/dsh-client-ui-primitives/client', () => ({
  Button: ({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => createElement('button', props, children),
  Tooltip: ({ children }: { children: ReactNode }) => children,
  IconTrashOutlineRegular: () => null,
  Modal: ({ open, title, description, children, footer }: { open: boolean; title: string; description: string; children: ReactNode; footer: ReactNode }) =>
    open ? <div role="dialog"><h2>{title}</h2><p>{description}</p>{children}{footer}</div> : null,
}))
afterEach(() => { cleanup(); document.body.replaceChildren() })
const prompt = { messageId: MessageId('latest'), seq: 7, text: 'original', attachmentCount: 1 }
const t = (key: keyof typeof zh) => zh[key]
function fixture(overrides: Partial<PromptResendActionProps> = {}) {
  const mount = document.createElement('span')
  const host = document.createElement('div')
  const inlineEditor = document.createElement('div')
  inlineEditor.dataset.testid = 'inline-editor'
  const editorRoot = document.createElement('div')
  host.append(mount, inlineEditor, editorRoot); document.body.append(host)
  const loadPrompt = vi.fn(async () => ({ ok: true as const, value: prompt }))
  const resendPrompt = vi.fn(async (): Promise<PromptResendResponse> => ({ ok: true, value: { ...prompt, submitted: true } }))
  const onEditingChange = vi.fn()
  const props: PromptResendActionProps = { messageId: 'latest',
    buttonTarget: { element: mount, editorElement: inlineEditor, buttonClass: 'copy-action', messageId: 'latest' },
    onEditingChange, loadPrompt, resendPrompt, useSession: select => select({ running: false, subagent: null }), t, ...overrides }
  const result = render(<PromptResendAction {...props} />, { container: editorRoot })
  return { ...result, props, loadPrompt, resendPrompt, onEditingChange, inlineEditor }
}
async function openEditor() {
  fireEvent.click(screen.getByRole('button', { name: '修改' }))
  await waitFor(() => expect(screen.getByRole('textbox')).toHaveProperty('value', 'original'))
}
const send = () => screen.getByRole('button', { name: '发送' })

describe('prompt resend editor', () => {
  it('edits in place inside the original row, then submits edited text exactly once', async () => {
    const { resendPrompt, onEditingChange, inlineEditor } = fixture()
    await openEditor()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(inlineEditor.contains(screen.getByRole('textbox'))).toBe(true)
    expect(document.activeElement).toBe(screen.getByRole('textbox'))
    expect(onEditingChange).toHaveBeenLastCalledWith('latest')
    expect(within(inlineEditor).getByText(content => content.includes(zh['edit.attachments']))).toBeTruthy()
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'edited' } })
    fireEvent.click(send())
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull())
    expect(resendPrompt).toHaveBeenCalledExactlyOnceWith(prompt.messageId, 7, 'edited')
    expect(onEditingChange).toHaveBeenLastCalledWith(null)
  })
  it('cancel restores the original message without sending; Escape cancels too', async () => {
    const { resendPrompt, onEditingChange } = fixture()
    await openEditor()
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'draft' } })
    fireEvent.click(screen.getByRole('button', { name: '取消' }))
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(onEditingChange).toHaveBeenLastCalledWith(null)
    await openEditor()
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Escape' })
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(resendPrompt).not.toHaveBeenCalled()
  })
  it('Ctrl+Enter sends; blank text cannot be sent', async () => {
    const { resendPrompt } = fixture()
    await openEditor()
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '   ' } })
    expect(send()).toHaveProperty('disabled', true)
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter', ctrlKey: true })
    expect(resendPrompt).not.toHaveBeenCalled()
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'edited' } })
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' })
    expect(resendPrompt).not.toHaveBeenCalled()
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter', ctrlKey: true })
    expect(resendPrompt).toHaveBeenCalledExactlyOnceWith(prompt.messageId, 7, 'edited')
  })
  it('does not allow editing a different latest prompt or while running', async () => {
    const { rerender, props } = fixture({ messageId: 'old', buttonTarget: null })
    expect(screen.queryByRole('button')).toBeNull()
    rerender(<PromptResendAction {...props} messageId="latest" buttonTarget={{ element: document.body, editorElement: null, buttonClass: '', messageId: 'latest' }} useSession={select => select({ running: true, subagent: null })} />)
    expect(screen.getByRole('button', { name: '修改' })).toHaveProperty('disabled', true)
  })
  it('rejects a stale row after authoritative load', async () => {
    fixture({ loadPrompt: async () => ({ ok: true, value: { ...prompt, messageId: MessageId('new') } }) })
    fireEvent.click(screen.getByRole('button', { name: '修改' }))
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(zh['edit.error.changed']))
    expect(send()).toHaveProperty('disabled', true)
  })
  it('keeps draft and recovery errors after original bubble is removed, retries with recovered seq', async () => {
    let resolve!: (value: PromptResendResponse) => void
    const resendPrompt = vi.fn(() => new Promise<PromptResendResponse>(done => { resolve = done }))
    const { rerender, props } = fixture({ resendPrompt })
    await openEditor()
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'edited' } })
    fireEvent.click(send())
    rerender(<PromptResendAction {...props} messageId={null} buttonTarget={null} />)
    expect(screen.queryByRole('dialog')).toBeNull()
    resolve({ ok: false, error: { code: 'RESEND_FAILED', message: 'failed', recovery: { prompt: { ...prompt, seq: 9 }, phase: 'prepare', submitted: false, retryable: true } } })
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy())
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(screen.getByRole('textbox')).toHaveProperty('value', 'edited')
    expect(screen.getByRole('textbox')).toHaveProperty('disabled', true)
    fireEvent.click(send())
    expect(resendPrompt).toHaveBeenLastCalledWith(prompt.messageId, 9, 'edited')
    resolve({ ok: true, value: { ...prompt, submitted: true } })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })
  it('blocks repeat submission after transport failure', async () => {
    fixture({ resendPrompt: async () => { throw new Error('network') } })
    await openEditor()
    fireEvent.click(send())
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(zh['edit.resend.uncertain']))
    expect(send()).toHaveProperty('disabled', true)
  })
})

describe('latest prompt placement', () => {
  const nodes = new Map([
    ['a', { id: 'older', key: 'a', kind: 'user', location: { turn: { turn: 1 } } }],
    ['b', { id: 'latest', key: 'b', kind: 'user', location: { turn: { turn: 2 } } }],
    ['c', { id: 'answer', key: 'c', kind: 'assistant' }],
  ])
  const snapshot = { order: ['a', 'b', 'c'], nodes, timeline: { turns: new Map() } }
  const olderSnapshot = { ...snapshot, order: ['a'] }
  it('does not move the edit button to an older prompt after normal system cleanup', () => {
    const cleanup = {
      type: 'system/message', seq: 485, time: 1,
      surfaceOp: { op: 'replace', startSeq: 359, endSeq: 359 }, sourceEventSeqs: [359],
      data: { turn: 2, step: 16, message: {
        id: 'host-system-cleanup', role: 'system', content: [], source: { kind: 'system-prompt' },
      } },
    } as unknown as Parameters<typeof turnDeletionDefinition.match>[0]
    const turns = new Map<number, { data: Map<string, { hidden: boolean }> }>()
    const match = turnDeletionDefinition.match(cleanup)
    if (match !== null) turns.set(Number(match.id), { data: new Map([['turn-delete', { hidden: true }]]) })
    expect(latestPromptId({ ...snapshot, timeline: { turns } })).toBe('latest')
  })

  it('uses durable payload identity and skips synthetic user projections on rc.4', () => {
    const durable = { id: 'context-id', key: 'durable', kind: 'user', data: { messageId: 'message-id' } }
    const synthetic = { id: 'synthetic-id', key: 'synthetic', kind: 'user', data: {} }
    expect(latestPromptId({ order: ['durable', 'synthetic'], nodes: new Map<string, typeof durable | typeof synthetic>([['durable', durable], ['synthetic', synthetic]]) })).toBe('message-id')
    expect(latestPromptId({ order: ['synthetic'], nodes: new Map([['synthetic', synthetic]]) })).toBeNull()
  })
  it('selects from the full chat order and excludes deleted turns', () => {
    expect(latestPromptId(snapshot)).toBe('latest')
    expect(latestPromptId({ ...snapshot, timeline: { turns: new Map([[2, { data: new Map([['turn-delete', { hidden: true }]]) }]]) } })).toBe('older')
    expect(latestPromptId({ order: [], nodes })).toBeNull()
  })
  it('uses the public action slot without host CSS or copy labels and follows latest identity', () => {
    const copy = vi.fn()
    const User = withPromptEditButton(({ node }: NavigationViewProps) => <div data-testid={(node as { id: string }).id}>
      <div>Prompt content <button aria-label="copy">attachment</button></div>
      <div className="public-actions"><time>12:00</time><PromptEditButtonMount messageId={(node as { id: string }).id} /><button aria-label="copy" onClick={copy}>copy</button></div>
    </div>)
    const Chat = withLatestPrompt(() => <>{['a', 'b'].map(key => <User key={key} node={nodes.get(key)} t={(key: string) => key} />)}</>)
    const factory = (_name: string, props: Record<string, unknown>) => <PromptResendAction {...props as unknown as PromptResendActionProps}
      useSession={select => select({ running: false, subagent: null })} t={t}
      loadPrompt={async () => ({ ok: true, value: prompt })} resendPrompt={async () => ({ ok: true, value: { ...prompt, submitted: true } })} />
    const { rerender } = render(<Chat useChat={select => select(snapshot)} renderFactorySlot={factory} />)
    const newest = screen.getByTestId('latest')
    expect(within(screen.getByTestId('older')).queryByRole('button', { name: '修改' })).toBeNull()
    const button = within(newest).getByRole('button', { name: '修改' })
    expect(button.parentElement?.nextElementSibling?.getAttribute('aria-label')).toBe('copy')
    fireEvent.click(newest.querySelector('.public-actions > button')!)
    expect(copy).toHaveBeenCalledOnce()
    rerender(<Chat useChat={select => select(olderSnapshot)} renderFactorySlot={factory} />)
    expect(within(newest).queryByRole('button', { name: '修改' })).toBeNull()
    expect(within(screen.getByTestId('older')).getByRole('button', { name: '修改' })).toBeTruthy()
  })
  it('replaces only the latest bubble with the inline editor and restores it on cancel', async () => {
    const User = withPromptEditButton(({ node }: NavigationViewProps) => <div className="hash_userRow" data-testid={(node as { id: string }).id}>
      <div>Prompt content</div>
      <div className="hash_actions"><PromptEditButtonMount messageId={(node as { id: string }).id} /><button className="hash_action" aria-label="copy">copy</button></div>
    </div>)
    const Chat = withLatestPrompt(() => <>{['a', 'b'].map(key => <section key={key} data-row={key}><User node={nodes.get(key)} t={(key: string) => key} /></section>)}</>)
    const factory = (_name: string, props: Record<string, unknown>) => <PromptResendAction {...props as unknown as PromptResendActionProps}
      useSession={select => select({ running: false, subagent: null })} t={t}
      loadPrompt={async () => ({ ok: true, value: prompt })} resendPrompt={async () => ({ ok: true, value: { ...prompt, submitted: true } })} />
    const { container } = render(<Chat useChat={select => select(snapshot)} renderFactorySlot={factory} />)
    const latestRow = container.querySelector('[data-row="b"]')!
    const bubbleWrapper = screen.getByTestId('latest').parentElement!
    expect(container.querySelector('[data-row="a"] [data-prompt-editor-mount]')).toBeNull()
    fireEvent.click(within(screen.getByTestId('latest')).getByRole('button', { name: '修改' }))
    await waitFor(() => expect(screen.getByRole('textbox')).toHaveProperty('value', 'original'))
    expect(latestRow.querySelector('[data-prompt-editor-mount]')!.contains(screen.getByRole('textbox'))).toBe(true)
    expect(bubbleWrapper.style.display).toBe('none')
    expect(screen.getByTestId('older').parentElement!.style.display).toBe('contents')
    fireEvent.click(screen.getByRole('button', { name: '取消' }))
    await waitFor(() => expect(bubbleWrapper.style.display).toBe('contents'))
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(within(screen.getByTestId('latest')).getByRole('button', { name: '修改' })).toBeTruthy()
  })
  it('restores both navigation and prompt wrappers when plugin effects dispose in forward order', () => {
    const original = () => null
    const view = { options: { id: 'chat' }, component: original }
    const user = { options: { key: 'user' }, component: original }
    const disposers: Array<() => void> = []
    const noop = () => {}
    const registerFactory = vi.fn(() => noop)
    apply({
      uiConversation: { events: { register: noop } },
      locale: { register: () => noop },
      effect: (setup: () => (() => void)) => { disposers.push(setup()) },
      slots: { registerFactory, register: () => noop, inject: (_name: string, setup: () => void) => setup(),
        entries: (name: string) => name === 'conversation.view' ? [view] : [user], subscribe: () => noop },
    } as unknown as ClientContext)
    expect(registerFactory).toHaveBeenCalledWith(expect.objectContaining({ name: 'conversation-controls.prompt-edit', scope: 'session' }), PromptResendAction)
    expect(view.component).not.toBe(original)
    expect(user.component).not.toBe(original)
    for (const dispose of disposers) dispose()
    expect(view.component).toBe(original)
    expect(user.component).toBe(original)
  })
  it('restores components and unsubscribes the adapter', () => {
    const original = () => null
    const view = { options: { id: 'chat' }, component: original }
    const user = { options: { key: 'user' }, component: original }
    const dispose = vi.fn()
    const cleanupAdapter = installPromptEditPlacement({ entries: name => name === 'conversation.view' ? [view] : [user], subscribe: () => dispose })
    expect(view.component).not.toBe(original)
    expect(user.component).not.toBe(original)
    cleanupAdapter()
    expect(view.component).toBe(original)
    expect(user.component).toBe(original)
    expect(dispose).toHaveBeenCalledTimes(2)
  })
})
