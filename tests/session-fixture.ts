import type { Context } from '@deepseek-ai/cordis'
import { checkSessionLog, SessionLogOffset, SESSION_FORMAT_VERSION, type SessionId, type SessionEvent } from '@deepseek-ai/dsh-session'
import { ArraySessionData, type SessionDataService } from '@deepseek-ai/dsh-session-data'
import type { Session } from '@deepseek-ai/dsh-session'

export function createSession(ctx: Context, id: SessionId, options: { seed?: readonly SessionEvent[] } = {}): Session {
  const header = { version: SESSION_FORMAT_VERSION, id, createdAt: Date.now(), isSeeded: false, delegationDepth: 0 } as const
  const data = new ArraySessionData(checkSessionLog(id, header, options.seed ?? [], SessionLogOffset(0), 'snapshot'), {} as SessionDataService)
  const session = ctx.sessions.prepare(data, { mode: 'create' })
  ctx.sessions.enter(session)
  ctx.sessions.announce(session)
  return session
}
