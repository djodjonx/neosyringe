// Run inside the temporary workspace, by tests/ci/workspace-consumer.test.ts, with the plugin of the packed archive.
// usage: node session.mjs invalidate <appDir> <container> <editedFile> <newTextFile>
//        node session.mjs references <appDir> <container>
// `invalidate` warms ONE plugin instance (one buildStart, one transform), rewrites the edited file on disk, and transforms
// again with the same instance. It sends no watcher event and no second buildStart: the only thing that can make the second
// transform see the new text is the session's own freshness probe (ProjectSession.revalidate, called by compileWith).
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { neoSyringePlugin } from '@djodjonx/neosyringe-plugin';

const [mode, appDir, container, editedFile, newTextFile] = process.argv.slice(2);
const config = path.join(appDir, 'tsconfig.json');
const warnings = [];

function hook(plugin, name, args) {
  const fn = Reflect.get(plugin, name);
  return typeof fn === 'function' ? Reflect.apply(fn, { warn: (message) => warnings.push(message) }, args) : undefined;
}

function transform(plugin) {
  try {
    const result = hook(plugin, 'transform', [readFileSync(container, 'utf8'), container]);
    if (typeof result === 'string') return result;
    return result && typeof result.code === 'string' ? result.code : readFileSync(container, 'utf8');
  } catch (error) {
    return `error: ${error instanceof Error ? error.message : String(error)}`;
  }
}

process.chdir(appDir);
const plugin = neoSyringePlugin.vite({ project: config });
hook(plugin, 'buildStart', [{}]);
const before = transform(plugin);
if (mode === 'references') {
  transform(plugin);
  console.log(JSON.stringify({ warnings, analysed: before.length > 0 && !before.startsWith('error:') }));
} else {
  writeFileSync(editedFile, readFileSync(newTextFile, 'utf8'));
  const after = transform(plugin);
  const clean = neoSyringePlugin.vite({ project: config });
  hook(clean, 'buildStart', [{}]);
  console.log(JSON.stringify({ changed: before !== after, sameAsClean: after === transform(clean), before, after }));
}
