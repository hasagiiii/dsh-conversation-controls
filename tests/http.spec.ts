import { Context } from '@deepseek-ai/cordis'
import { SessionId } from '@deepseek-ai/dsh-session'
import SessionStore from '@deepseek-ai/dsh-session-store'
import { createSession } from './session-fixture.ts'
import { createSystemMessage, createUserMessage } from '@deepseek-ai/dsh-llm'
import { describe, expect, it } from 'vitest'
import { handleTurnDelete, handlePromptEdit, requestJson, type HttpServerLike } from '../src/http.ts'
import { apply } from '../src/index.ts'

function request(body: string, method = 'POST', contentType = 'application/json') {
  return { method, headers: { 'content-type': contentType }, readableEnded: false,
    async *[Symbol.asyncIterator]() { yield new TextEncoder().encode(body); this.readableEnded = true },
  }
}
function response() {
  return { status: 0, body: '', writeHead(status: number) { this.status = status }, end(body = '') { this.body = body } }
}
const ctx = { agents: { get: () => undefined } } as unknown as Context
const owner = { principal: { kind: 'owner' } }

describe('conversation controls HTTP', () => {
  it.each([false, true])('routes resend and exposes accurate recovery on failure=%s', async fail => {
    const local = new Context()
    await local.plugin(SessionStore)
    const session = createSession(local, SessionId(`http-resend-${fail}`))
    session.append('turn/start', { turn: 1 })
    session.append('step/start', { turn: 1, step: 1 })
    session.append('system/message', { turn: 1, step: 1, message: createSystemMessage('') }, { surfaceOp: 'append' })
    const prompt = session.append('user/message', createUserMessage({ content: [{ type: 'text', text: 'old' }], source: { kind: 'user' } }), { surfaceOp: 'append' })
    session.append('step/end', { turn: 1, step: 1 })
    session.append('turn/end', { turn: 1, reason: { kind: 'completed' } })
    let sent = 0
    const agent = { session, status: 'idle', options: {}, inbox: { nextTurn: [], nextStep: [] },
      phase: { kind: 'maintenance', lastTurn: 1 },
      runMaintenance: (job: (signal: AbortSignal) => Promise<unknown>) => job(new AbortController().signal),
      send: () => { sent += 1 },
    }
    local.provide('agents', { get: () => agent } as unknown as Context['agents'])
    if (fail) local.sessions.flush = async () => { throw new Error('disk full') }
    const res = response()
    await handlePromptEdit(local, request(JSON.stringify({ action: 'resend', sessionId: session.id, messageId: prompt.data.id, expectedSeq: Number(prompt.seq), text: 'new' })), res, owner)
    const body = JSON.parse(res.body)
    if (fail) {
      expect(res.status).toBe(500)
      expect(sent).toBe(0)
      expect(body).toMatchObject({ ok: false, error: { code: 'RESEND_FAILED', recovery: { phase: 'save', submitted: false, retryable: true, prompt: { text: 'new' } } } })
    } else {
      expect(res.status).toBe(200)
      expect(sent).toBe(1)
      expect(body).toMatchObject({ ok: true, value: { text: 'new', submitted: true } })
    }
  })

  it('handles a request whose data/end were already consumed by the WSL router', async () => {
    const body = JSON.stringify({ sessionId: 'diagnostic', assistantMessageId: 'last' })
    const req = request(body)
    for await (const _chunk of req) { /* router inspects session ownership */ }
    expect(req.readableEnded).toBe(true)
    req[Symbol.asyncIterator] = async function* () { yield new TextEncoder().encode(body) }
    const res = response()
    await handleTurnDelete(ctx, req, res, owner)
    expect(res.status).toBe(409)
    expect(JSON.parse(res.body).error.code).toBe('TARGET_NOT_FOUND')
  })

  it('decodes UTF-8 split across chunks and rejects oversized input', async () => {
    const bytes = new TextEncoder().encode(JSON.stringify({ text: '修改提问' }))
    const req = { async *[Symbol.asyncIterator]() { for (const byte of bytes) yield new Uint8Array([byte]) } }
    expect(await requestJson(req)).toEqual({ text: '修改提问' })
    await expect(requestJson(request('x'.repeat(1024 * 1024 + 1)))).rejects.toThrow('too large')
  })

  it('returns a visible error for malformed input, wrong method and media type', async () => {
    for (const [req, status] of [
      [request('{bad'), 400], [request('[]'), 400],
      [request('{}', 'GET'), 405], [request('{}', 'POST', 'text/plain'), 415],
    ] as const) {
      const res = response()
      await handleTurnDelete(ctx, req, res, owner)
      expect(res.status).toBe(status)
    }
  })

  it('returns a normal prompt response when the target session is absent', async () => {
    const res = response()
    await handlePromptEdit(ctx, request(JSON.stringify({ action: 'load', sessionId: 'missing' })), res, owner)
    expect(res.status).toBe(409)
    expect(JSON.parse(res.body).error.code).toBe('TARGET_NOT_FOUND')
  })

  it.each([undefined, { principal: { kind: 'remote-user' } }])('rejects unprivileged peers before reading or mutating (%j)', async peer => {
    const forbiddenContext = { agents: { get: () => { throw new Error('must not access agents') } } } as unknown as Context
    for (const handler of [handleTurnDelete, handlePromptEdit]) {
      const req = request(JSON.stringify({ principal: { kind: 'owner' }, sessionId: 'missing' }))
      const res = response()
      await handler(forbiddenContext, req, res, peer)
      expect(res.status).toBe(403)
      expect(JSON.parse(res.body)).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } })
      expect(req.readableEnded).toBe(false)
    }
  })

  it('keeps registered routes authenticated and forwards only the admitted peer', async () => {
    const routes: Parameters<HttpServerLike['register']>[0][] = []
    const host = {
      agents: ctx.agents,
      inject: () => {},
      effect: (effect: () => unknown) => effect(),
      webServer: { register: (route: typeof routes[number]) => { routes.push(route); return () => {} } },
    } as unknown as Context
    apply(host)
    expect(routes).toHaveLength(2)
    for (const route of routes) {
      expect(route).not.toHaveProperty('auth') // WebServer defaults to required.
      for (const peer of [owner, { principal: { kind: 'remote-user' } }, undefined]) {
        const res = response()
        await route.handler(request(JSON.stringify({ sessionId: 'missing', principal: { kind: 'owner' } })), res, peer)
        expect(res.status).toBe(peer === owner ? 409 : 403)
        expect(JSON.parse(res.body).error.code).toBe(peer === owner ? 'TARGET_NOT_FOUND' : 'FORBIDDEN')
      }
    }
  })
})
