// Run in a node child by expect-binding.ts: the compiler that the built core, plugin and CLI read, as each of them reads it.
// The plugin and the CLI call `installedCompiler(import.meta.url)` from their own dist, so `typescript` is the one that sits
// beside them; core does the same from its own. The output is one JSON line: { core, unplugin, cli } of { version, binding }.
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const repo = path.resolve(process.argv[2]);
const context = await import(pathToFileURL(path.join(repo, 'packages/core/dist/TSContext.mjs')).href);
const entries = { core: 'dist/TSContext.mjs', unplugin: 'dist/index.mjs', cli: 'dist/index.mjs' };
const report = {};
for (const [name, entry] of Object.entries(entries)) {
  const from = pathToFileURL(path.join(repo, 'packages', name, entry)).href;
  const { version } = context.installedCompiler(from);
  const picked = context.selectBinding({ version });
  report[name] = { version, binding: 'unsupported' in picked ? `unsupported: ${picked.unsupported}` : picked.binding.id };
}
console.log(JSON.stringify(report));
