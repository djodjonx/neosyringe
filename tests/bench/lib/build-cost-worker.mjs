// One build of the bench in a fresh process: `node build-cost-worker.mjs <project> <plugin entry> <esbuild entry>`.
// It prints the file reads of the build, through `fs.readFileSync`: the count does not move with the machine.
import fs from 'node:fs';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import { pathToFileURL } from 'node:url';

let reads = 0;
const readFileSync = fs.readFileSync;
fs.readFileSync = function counted(...args) {
  reads += 1;
  return readFileSync.apply(this, args);
};
// The named imports of `node:fs` of the modules loaded after this point see the counting function too.
syncBuiltinESMExports();

const [project, plugin, esbuild] = process.argv.slice(2);
const { build } = createRequire(import.meta.url)(esbuild);
const { neoSyringePlugin } = await import(pathToFileURL(plugin).href);
const before = reads;
const result = await build({
  absWorkingDir: project,
  entryPoints: ['src/container.ts'],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  external: ['@djodjonx/neosyringe'],
  plugins: [neoSyringePlugin.esbuild()],
  logLevel: 'silent',
});
if (result.outputFiles[0].text.includes('defineBuilderConfig(')) throw new Error('the plugin did not transform the container');
process.stdout.write(JSON.stringify({ reads: reads - before }));
