import { createContext, createElement, useContext, useLayoutEffect, useMemo, useRef, useState, type ComponentType, type ReactNode, type Dispatch, type SetStateAction } from 'react'
import type { PromptButtonTarget } from './PromptResendAction.tsx'
import type { NavigationSlots, NavigationViewProps } from './turn-navigation.tsx'

export const PROMPT_EDIT_FACTORY = 'conversation-controls.prompt-edit'
interface UserNode {
  readonly id: string
  readonly data?: { readonly messageId?: string }
  readonly key: string
  readonly kind: string
  readonly visibility?: string
  readonly location?: { turn?: { turn: number } }
}
interface PromptChatSnapshot {
  readonly order: readonly string[]
  readonly nodes: { get(key: string): UserNode | undefined }
  readonly timeline?: { turns: ReadonlyMap<number, { data: { get(key: string): unknown } }> }
}
const LatestPrompt = createContext<{
  latest: string | null
  editing: string | null
  setTarget: Dispatch<SetStateAction<PromptButtonTarget | null>>
} | null>(null)
const PromptActionMount = createContext<((element: HTMLSpanElement | null) => void) | null>(null)

/** The durable message identity is carried by the user payload in DSH 0.3. */
function messageId(node: UserNode): string | undefined {
  return node.data === undefined ? node.id : node.data.messageId
}

/** Official user-actions list contribution; the host owns its position. */
export function PromptEditActionMount({ messageId: id }: { messageId: string }) {
  const context = useContext(LatestPrompt)
  const mount = useContext(PromptActionMount)
  return mount !== null && context?.latest === id
    ? <span ref={mount} data-prompt-edit-mount="" style={{ display: 'inline-flex' }} /> : null
}

export const PromptEditButtonMount = PromptEditActionMount

/** Read inside the selector: the host's node store is mutable. */
export function latestPromptId(snapshot: PromptChatSnapshot): string | null {
  for (let index = snapshot.order.length - 1; index >= 0; index--) {
    const node = snapshot.nodes.get(snapshot.order[index]!)
    if (node?.kind !== 'user' || node.visibility === 'hidden') continue
    const turn = node.location?.turn?.turn
    const deletion = turn === undefined ? undefined : snapshot.timeline?.turns.get(turn)?.data.get('turn-delete') as { hidden?: boolean } | undefined
    const id = messageId(node)
    if (!deletion?.hidden && id !== undefined) return id
  }
  return null
}

export function withLatestPrompt(Component: ComponentType<NavigationViewProps>) {
  function Provider(props: NavigationViewProps) {
    const useChat = props.useChat as <T>(select: (snapshot: PromptChatSnapshot) => T) => T
    const latest = useChat(latestPromptId)
    const [target, setTarget] = useState<PromptButtonTarget | null>(null)
    // The factory reports which row it is editing in place; that row hides its
    // original bubble so the editor visually replaces the message.
    const [editing, setEditing] = useState<string | null>(null)
    const value = useMemo(() => ({ latest, editing, setTarget }), [latest, editing])
    const renderFactory = props.renderFactorySlot as ((name: string, props: Record<string, unknown>) => ReactNode) | undefined
    return <LatestPrompt.Provider value={value}>
      {createElement(Component, props)}
      {renderFactory?.(PROMPT_EDIT_FACTORY, { messageId: latest, buttonTarget: target, onEditingChange: setEditing })}
    </LatestPrompt.Provider>
  }
  return function PromptView(props: NavigationViewProps) {
    return props.useChat === undefined ? createElement(Component, props) : <Provider {...props} />
  }
}

export function withPromptEditButton(Component: ComponentType<NavigationViewProps>, _useUserActions = true) {
  return function PromptRow(props: NavigationViewProps) {
    const context = useContext(LatestPrompt)
    const node = props.node as UserNode | undefined
    const editor = useRef<HTMLDivElement>(null)
    const [actionMount, setActionMount] = useState<HTMLSpanElement | null>(null)
    const setTarget = context?.setTarget
    const id = node === undefined ? undefined : messageId(node)
    const active = context !== null && id === context.latest && context.latest !== null
    const editing = active && context.editing === id
    useLayoutEffect(() => {
      if (!active || actionMount === null || editor.current === null) return
      setTarget?.({ element: actionMount, editorElement: editor.current, buttonClass: '', messageId: id! })
      return () => setTarget?.(current => current?.element === actionMount ? null : current)
    }, [active, id, setTarget, actionMount])
    // Hide (never unmount) the host row while editing so its state, the Copy
    // control and the button mount survive a cancel.
    return <PromptActionMount.Provider value={setActionMount}>
      {active && <div ref={editor} data-prompt-editor-mount="" style={editing ? editorMountStyle : hiddenStyle} />}
      <div style={editing ? hiddenStyle : contentsStyle}>{createElement(Component, props)}</div>
    </PromptActionMount.Provider>
  }
}

const contentsStyle = { display: 'contents' } as const
const hiddenStyle = { display: 'none' } as const
const editorMountStyle = { display: 'block', width: '100%', minWidth: 0 } as const

/** Preserve the inline editor and session-scoped recovery state around host rows. */
export function installPromptEditPlacement(slots: NavigationSlots): () => void {
  if (slots.entries === undefined) return () => {}
  const patched = new Map<ReturnType<NonNullable<NavigationSlots['entries']>>[number], {
    original: ComponentType<NavigationViewProps>; wrapped: ComponentType<NavigationViewProps>
  }>()
  const install = () => {
    for (const name of ['conversation.view', 'conversation.chat.node']) {
      for (const entry of slots.entries!(name)) {
        const options = entry.options as { id?: string; key?: string }
        if ((name === 'conversation.view' ? options.id !== 'chat' : options.key !== 'user') || patched.has(entry)) continue
        if (Object.getOwnPropertyDescriptor(entry, 'component')?.writable !== true) continue
        const original = entry.component
        const wrapped = name === 'conversation.view' ? withLatestPrompt(original) : withPromptEditButton(original, true)
        entry.component = wrapped
        patched.set(entry, { original, wrapped })
      }
    }
  }
  const subscriptions = ['conversation.view', 'conversation.chat.node'].map(name => slots.subscribe?.(name, install))
  install()
  return () => {
    subscriptions.forEach(dispose => dispose?.())
    for (const [entry, { original, wrapped }] of patched) if (entry.component === wrapped) entry.component = original
    patched.clear()
  }
}
