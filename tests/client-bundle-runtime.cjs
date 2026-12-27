// Run with the installed Electron in Node mode after the project build.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const fixtures = path.join(root, '.scratch/client-bundle-runtime');
assert.ok(process.env.DSH_INSTALL_DIR, 'Run inside DSH so its installed source can be verified');
execFileSync(process.execPath, [path.join(__dirname, 'client-runtime-fixture.cjs'), fixtures], { stdio: 'inherit', env: process.env });
const version = JSON.parse(fs.readFileSync(path.join(fixtures, 'version.json'), 'utf8')).version;
assert.equal(version, require('../package.json').devDependencies['@deepseek-ai/dsh-client-ui-conversation']);
const { SlotCore } = require(path.join(fixtures, 'slots.cjs'));
let registration;
vm.runInNewContext(fs.readFileSync(path.join(root, 'lib/client.js'), 'utf8'), {
  window: { __ModuleLoader__: { load(value) { assert.equal(registration, undefined); registration = value; } } },
});
assert.equal(registration.id, 'dsh-conversation-controls');
assert.equal(registration.meta, undefined, 'This plugin has inline styles only');
const requested = new Set();
const plugin = registration.factory(id => {
  requested.add(id);
  if (id === '@deepseek-ai/dsh-client-ui-primitives/client') return {};
  assert.ok(['react', 'react/jsx-runtime', 'react-dom'].includes(id), 'Unexpected bundled dependency: ' + id);
  return require(id);
});
assert.equal(typeof plugin.apply, 'function');
assert.deepEqual([...requested].sort(), ['@deepseek-ai/dsh-client-ui-primitives/client', 'react', 'react-dom', 'react/jsx-runtime'].sort());
const core = new SlotCore();
core.register({ name: 'root', children: {
  'conversation.view': { kind: 'list', scope: 'session' },
  'conversation.chat.node': { kind: 'keyed', scope: 'session' },
  'conversation.chat.assistant-actions': { kind: 'list', scope: 'session' },
  'conversation.chat.user-actions': { kind: 'list', scope: 'session' },
  'conversation.chat.turnTail': { kind: 'list', scope: 'session' },
  'conversation.input.right': { kind: 'list', scope: 'session' },
} }, () => null);
const original = () => null;
core.register({ name: 'conversation.view', id: 'chat' }, original);
core.register({ name: 'conversation.chat.node', key: 'user' }, original);
const disposers = [];
core.inject = (_name, setup) => { const dispose = setup(); disposers.push(dispose); return dispose; };
plugin.apply({ slots: core, locale: { register: () => () => {} }, uiConversation: { events: { register: () => () => {} } },
  effect: setup => { const dispose = setup(); if (dispose) disposers.push(dispose); } });
assert.equal(core.entries('conversation.chat.user-actions').length, 1);
assert.equal(core.entries('conversation.chat.turnTail').length, 1);
assert.equal(core.entries('conversation.chat.turnTail')[0].select, undefined);
assert.notEqual(core.entries('conversation.view')[0].component, original);
for (const dispose of disposers.reverse()) dispose();
assert.equal(core.entries('conversation.view')[0].component, original);
assert.equal(core.entries('conversation.chat.node')[0].component, original);
assert.equal(core.entries('conversation.chat.user-actions').length, 0);
console.log(`PASS: built lazy client factory, external React/UI modules, actual ${version} SlotCore registration and disposal`);
