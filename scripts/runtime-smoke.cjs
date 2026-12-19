// Run with the installed Electron executable and ELECTRON_RUN_AS_NODE=1.
// Loads the built plugin against that installation without touching its profile.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire, Module } = require('node:module');
const installedRoot = process.env.DSH_INSTALL_DIR;
assert(installedRoot, 'DSH_INSTALL_DIR is required');
const installed = createRequire(path.join(installedRoot, 'package.json'));
const ts = require('typescript');
const { Context } = installed('@deepseek-ai/cordis');
const { SessionId, SessionLogOffset, buildSessionHeader, checkSessionLog } = installed('@deepseek-ai/dsh-session');
const { SessionStore } = installed('@deepseek-ai/dsh-session-store');
const { SessionDataService, ArraySessionData } = installed('@deepseek-ai/dsh-session-data');
const { SessionProjectionRegistry } = installed('@deepseek-ai/dsh-session-projection');
const { createSystemMessage, createUserMessage, createAssistantMessage } = installed('@deepseek-ai/dsh-llm');
const moduleCache = new Map();
function loadPluginFile(filename) {
 if (moduleCache.has(filename)) return moduleCache.get(filename).exports;
 const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
   compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
 }).outputText;
 const artifact = new Module(filename);
 artifact.filename = filename;
 artifact.paths = Module._nodeModulePaths(path.dirname(filename));
 artifact.require = spec => spec.startsWith('@deepseek-ai/') ? installed(spec)
   : spec.startsWith('.') ? loadPluginFile(path.resolve(path.dirname(filename), spec)) : require(spec);
 moduleCache.set(filename, artifact);
 artifact._compile(compiled, filename);
 return artifact.exports;
}
const plugin = loadPluginFile(path.resolve(__dirname, process.argv.includes('--source') ? '../src/index.ts' : '../lib/index.js'));
class MemoryData extends SessionDataService {
  async createData(header, options = {}) {
    return new ArraySessionData(checkSessionLog(header.id, header, options.seed, options.inheritedEventCount, 'snapshot'), this);
  }
  async open() { throw new Error('isolated test does not open persisted data'); }
}
(async () => {
 const ctx = new Context();
 await ctx.plugin(MemoryData);
 await ctx.plugin(SessionStore);
 await ctx.plugin(SessionProjectionRegistry);
 const data = await ctx.sessionData.create(SessionId('conversation-controls-compat-test'));
 const session = ctx.sessions.prepare(data, { mode: 'create' });
 await data.flush();
 const detach = ctx.sessions.enter(session);
 ctx.sessions.announce(session);
 const appendTurn = (turn, question, answer) => {
   session.append('turn/start', { turn });
    session.append('step/start', { turn, step: 1 });
    if (session.surface.nodes.length === 0) session.append('system/message', { turn, step: 1, message: createSystemMessage('') }, { surfaceOp: 'append' });
   session.append('user/message', createUserMessage({ content: [{ type: 'text', text: question }], source: { kind: 'user' } }), { surfaceOp: 'append' });
   const assistant = session.append('assistant/message', { turn, step: 1, message: createAssistantMessage({ content: [{ type: 'text', text: answer }], source: { provider: 'compat-test', model: 'isolated' } }), stream: [] }, { surfaceOp: 'append' });
   session.append('step/end', { turn, step: 1 });
   session.append('turn/end', { turn, reason: { kind: 'completed' } });
   return assistant;
 };
 appendTurn(1, 'question-one', 'answer-one');
 const middle = appendTurn(2, 'question-two', 'answer-two');
 appendTurn(3, 'question-three', 'answer-three');
 const inbox = { nextTurn: [], nextStep: [] };
 const submitted = [];
  const agent = {
    id: session.id, session, status: 'idle', options: {}, ctx, inbox, phase: { kind: 'idle', lastTurn: 3 },
    async runMaintenance(fn) {
      const phase = this.phase = { kind: 'maintenance', lastTurn: this.phase.lastTurn };
      try { return await fn(new AbortController().signal); }
      finally { this.phase = { kind: 'idle', lastTurn: phase.lastTurn }; }
    },
    send: (...args) => { submitted.push(args); inbox.nextTurn.push(args[0]); },
  };
 const routes = new Map();
 ctx.provide('agents', { get: id => id === session.id ? agent : undefined });
 ctx.provide('webServer', { register: route => { routes.set(route.path, route); return () => routes.delete(route.path); } });
 plugin.apply(ctx);
 // Complete the optional child registration before exercising consumers.
 await new Promise(resolve => setImmediate(resolve));
 async function request(route, body) {
   let status; let result;
   const req = { method: 'POST', headers: { 'content-type': 'application/json' }, async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify(body)); } };
   const res = { writeHead: code => { status = code; }, end: text => { result = JSON.parse(text); } };
   await routes.get(route).handler(req, res, { principal: { kind: 'owner' } });
   assert.equal(status, 200, JSON.stringify(result));
   assert.equal(result.ok, true, JSON.stringify(result));
   return result.value;
 }
 const deleted = await request(plugin.TURN_DELETE_PATH, { sessionId: session.id, assistantMessageId: middle.data.message.id });
 assert.equal(deleted.turn, 2);
 const deletionState = session.readonlyView().getState('conversationControlsDeletedTurns');
 assert(deletionState, 'real projection registered on the bound SessionData service');
  assert.deepEqual(deletionState.value, [2, 4]);
  assert.equal(agent.phase.lastTurn, 4, 'maintenance counter includes the new marker lifecycle');
 assert(plugin.isTurnDeleteEvent(session.eventAt(deleted.seq)));
 const surfaceTexts = () => session.deriveMessages().flatMap(m => m.content).filter(b => b.type === 'text').map(b => b.text);
 assert.deepEqual(surfaceTexts(), ['question-one', 'answer-one', 'question-three', 'answer-three']);
 const duplicate = await request(plugin.TURN_DELETE_PATH, { sessionId: session.id, assistantMessageId: middle.data.message.id });
 assert.equal(duplicate.seq, deleted.seq);
 const prompt = await request(plugin.PROMPT_EDIT_PATH, { sessionId: session.id, action: 'load' });
 assert.equal(prompt.text, 'question-three');
 const saved = await request(plugin.PROMPT_EDIT_PATH, { sessionId: session.id, action: 'save', messageId: prompt.messageId, expectedSeq: prompt.seq, text: 'edited-three' });
 assert.equal(saved.text, 'edited-three');
 const resent = await request(plugin.PROMPT_EDIT_PATH, { sessionId: session.id, action: 'resend', messageId: saved.messageId, expectedSeq: saved.seq, text: 'resent-three' });
 assert.equal(resent.submitted, true);
 assert.equal(submitted.length, 1);
 assert.equal(submitted[0][0].content[0].text, 'resent-three');
 assert.equal(submitted[0][1], 'next-turn');
 assert.equal(submitted[0][2], true);
 assert.deepEqual(surfaceTexts(), ['question-one', 'answer-one']);
 // Restore into a fresh real store entry, validating all emitted log rows.
 const header = buildSessionHeader(SessionId('conversation-controls-compat-replay'));
 const replayData = new ArraySessionData(checkSessionLog(header.id, header, await data.readEvents(), SessionLogOffset(0), 'restore'), ctx.sessionData);
 const replay = ctx.sessions.prepare(replayData, { mode: 'restore' });
 assert.deepEqual(replay.deriveMessages().flatMap(m => m.content).filter(b => b.type === 'text').map(b => b.text), ['question-one', 'answer-one']);
 console.log(JSON.stringify({ version: installed('@deepseek-ai/dsh/package.json').version, format: session.header.version, checks: ['host apply/routes', 'middle-turn delete', 'idempotent delete', 'prompt load', 'prompt save', 'prompt resend dispatch', 'edited response hidden', 'new runtime replay validation'], events: session.seq }));
 detach();
 await data.close();
 await replayData.close();
})().catch(error => { console.error(error); process.exitCode = 1; });
