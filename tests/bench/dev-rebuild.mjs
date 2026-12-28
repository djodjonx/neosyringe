/**
 * A dev rebuild with two copies of the plugin: `pnpm bench:dev-rebuild <base> <next>`. Each is a folder whose `node_modules`
 * holds `vite`, `typescript`, `@djodjonx/neosyringe` and `@djodjonx/neosyringe-plugin`. See contributing/benchmarks/dev-rebuild.md.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { loadavg, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { compare, EDITED, report, writeDevProject } from './lib/dev-rebuild.mjs';

const script = fileURLToPath(import.meta.url);
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

/** One dev server on the project of the working directory: a first load, then `edits` edits of one service, each timed. */
async function rebuilds(dir, edits) {
  const require = createRequire(join(dir, 'package.json'));
  const load = (name) => import(pathToFileURL(require.resolve(name)).href);
  const { createServer } = await load('vite');
  const plugin = await load('@djodjonx/neosyringe-plugin');
  const server = await createServer({
    root: dir,
    configFile: false,
    logLevel: 'error',
    server: { middlewareMode: true, hmr: false, ws: false },
    appType: 'custom',
    optimizeDeps: { noDiscovery: true },
    plugins: [(plugin.neoSyringePlugin ?? plugin.default).vite()],
  });
  const total = async () => (await server.ssrLoadModule('/src/main.ts')).total();
  const before = await total();
  const file = join(dir, `src/s/s${EDITED}.ts`);
  const text = readFileSync(file, 'utf8');
  const ms = [];
  const cpuMs = [];
  for (let edit = 0; edit < edits; edit += 1) {
    await pause(300);
    const seen = new Promise((done) => server.watcher.once('change', done));
    writeFileSync(file, text.replace(`return ${EDITED}`, `return ${1000 + edit}`));
    await seen;
    await pause(200);
    const cpu = process.cpuUsage();
    const start = performance.now();
    const after = await total();
    ms.push(performance.now() - start);
    const used = process.cpuUsage(cpu);
    cpuMs.push((used.user + used.system) / 1000);
    // A rebuild that serves the old module is fast and worth nothing.
    if (after !== before + 1000 + edit - EDITED) throw new Error(`stale rebuild: ${after} after edit ${edit}, ${before} before`);
  }
  writeFileSync(file, text);
  await server.close();
  return { ms, cpuMs };
}

/** One run: a fresh project and a fresh process, so no run reads what another left. */
function run(copy, shape, { modules, edits }) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'neosyringe-dev-rebuild-')));
  try {
    writeDevProject(dir, shape, modules);
    symlinkSync(join(copy.dir, 'node_modules'), join(dir, 'node_modules'), 'junction');
    const load = loadavg()[0];
    const child = spawnSync(process.execPath, [script, '--worker', dir, '--edits', String(edits)], { cwd: dir, encoding: 'utf8' });
    if (child.status !== 0) throw new Error(`${copy.name}, ${shape}:\n${child.stderr}${child.stdout}`);
    const sample = JSON.parse(child.stdout.trim().split('\n').at(-1));
    const whole = (values) => values.map(Math.round).join(' ');
    process.stderr.write(`${shape} ${copy.name}: ms ${whole(sample.ms)}, CPU ms ${whole(sample.cpuMs)}, load ${load.toFixed(1)}\n`);
    return Promise.resolve({ ...sample, load });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    worker: { type: 'string' },
    modules: { type: 'string', default: '399' },
    runs: { type: 'string', default: '5' },
    edits: { type: 'string', default: '4' },
  },
});

if (values.worker) {
  const sample = await rebuilds(values.worker, Number(values.edits));
  process.stdout.write(`${JSON.stringify(sample)}\n`);
  process.exit(0);
}

const copies = positionals.map((dir, index) => ({ name: index === 0 ? 'base' : 'next', dir: resolve(dir) }));
if (copies.length !== 2 || !copies.every((copy) => existsSync(join(copy.dir, 'node_modules')))) {
  process.stderr.write(`Usage: node ${join(dirname(script), 'dev-rebuild.mjs')} <base> <next> [--modules 399] [--runs 5] [--edits 4]\n`);
  process.exit(1);
}
const settings = { modules: Number(values.modules), edits: Number(values.edits) };
const rows = await compare({ copies, runs: Number(values.runs), run: (copy, shape) => run(copy, shape, settings) });
process.stdout.write(`${report(rows)}\n`);
