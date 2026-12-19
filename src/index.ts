import type { Context } from '@deepseek-ai/cordis'
import { handleTurnDelete, handlePromptEdit, TURN_DELETE_PATH, PROMPT_EDIT_PATH } from './http.ts'
import { deletedTurnsProjectionDefinition, type DeletedTurnsProjectionRegistry } from './deleted-turns-projection.ts'
export { loadLastPrompt, saveLastPrompt, resendLastPrompt, PromptEditError } from './prompt-edit.ts'

export { TURN_DELETE_PATH, PROMPT_EDIT_PATH } from './http.ts'
export {
  deleteTurn,
  appendDeletionMarker,
  deletedTurnOf,
  isTurnDeleteEvent,
  tombstoneSource,
  TOMBSTONE_MODEL,
  TOMBSTONE_PROVIDER,
  TurnDeleteError,
  type TurnDeleteErrorCode,
  type TurnDeleteReceipt,
} from './turn-delete.ts'

export const name = 'conversation-controls'
export const inject = ['sessions', 'agents', 'webServer']

export function apply(ctx: Context): void {
  // Optional child dependency: old hosts still expose the deletion/edit routes.
  ctx.inject(['sessionProjections'] as never, async scope => {
    const registry = (scope as unknown as { sessionProjections: DeletedTurnsProjectionRegistry }).sessionProjections
    // Current hosts hand off state registration asynchronously. Keep the child
    // loading until it is ready and let Cordis surface registration failures.
    await registry.register(deletedTurnsProjectionDefinition)
  })
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: TURN_DELETE_PATH,
    handler: (request, response, peer) => handleTurnDelete(ctx, request, response, peer),
  }), 'conversation-controls: delete route')
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: PROMPT_EDIT_PATH,
    handler: (request, response, peer) => handlePromptEdit(ctx, request, response, peer),
  }), 'conversation-controls: prompt route')
}
