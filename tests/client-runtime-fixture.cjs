// Executed only by the installed Electron runtime so fs can read app.asar.
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const root = path.dirname(process.env.DSH_INSTALL_DIR);
const sources = {
  slots: ['dsh-client-ui-slots', 'src/client/index.ts'],
  user: ['dsh-client-ui-chat', 'src/client/chat/MessageItem.tsx'],
};
const out = process.argv[2];
fs.mkdirSync(out, { recursive: true });
for (const [name, [pkg, file]] of Object.entries(sources)) {
  const source = fs.readFileSync(path.join(root, pkg, file), 'utf8');
  // SlotCore has only type imports but re-exports adjacent type/runtime modules.
  // The user renderer test retains its complete module and supplies UI dependencies.
  const input = name === 'slots' ? source.replace(/^export \* from .*$/gm, '') : source;
  const js = ts.transpileModule(input, { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
  } }).outputText;
  fs.writeFileSync(path.join(out, name + '.cjs'), js);
}
fs.writeFileSync(path.join(out, 'version.json'), fs.readFileSync(path.join(process.env.DSH_INSTALL_DIR, 'package.json')));
