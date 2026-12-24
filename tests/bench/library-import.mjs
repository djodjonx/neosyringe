/**
 * The cost of one library import, per TypeScript version: an esbuild context over a small backend (one container, one zod import),
 * timed on its first build, on a rebuild with no edit and on a rebuild after an edit. Issue #465.
 *
 *   pnpm build && node tests/bench/library-import.mjs <label> [runs]
 *
 * `label` names the rows (`before`, `after`). Each run is a new process. It prints one row of medians per version and build:
 * `| label | typescript | build | runs | median (ms) |`. zod and each TypeScript are installed in a temporary folder, from the npm
 * registry: neither is a dependency of the repository.
 */
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ZOD = '4.1.12';
const TYPESCRIPTS = ['6.0.3', '7.1.2'];
const BUILDS = ['first', 'unedited', 'edited'];
const script = fileURLToPath(import.meta.url);

const service = (mark) => [
  "import { z } from 'zod';",
  `export const mark = '${mark}';`,
  'export const User = z.object({ name: z.string(), age: z.number().int() });',
  '',
].join('\n');

/** One run, in the sandbox: the three builds of one process. */
async function child(project) {
  const sandbox = (name) => import(pathToFileURL(path.join(project, '..', 'node_modules', name)).href);
  const { neoSyringePlugin } = await sandbox('@djodjonx/neosyringe-plugin/dist/index.mjs');
  const { context } = await sandbox('esbuild/lib/main.js');
  writeFileSync(path.join(project, 'service.ts'), service('MARK0'));
  const built = await context({
    absWorkingDir: project,
    entryPoints: ['main.ts'],
    bundle: true,
    write: false,
    format: 'esm',
    logLevel: 'silent',
    external: ['@djodjonx/neosyringe'],
    plugins: [neoSyringePlugin.esbuild({ project: path.join(project, 'tsconfig.json') })],
  });
  const times = {};
  try {
    for (const build of BUILDS) {
      if (build === 'edited') writeFileSync(path.join(project, 'service.ts'), service('MARK1'));
      const start = performance.now();
      const out = await built.rebuild();
      times[build] = performance.now() - start;
      const text = out.outputFiles[0].text;
      if (!text.includes('NEO_CONTAINER_DESTROYED') || !text.includes(build === 'edited' ? 'MARK1' : 'MARK0')) {
        throw new Error(`the ${build} build does not hold the container and the service`);
      }
    }
  } finally {
    await built.dispose();
  }
  process.stdout.write(`${JSON.stringify(times)}\n`, () => process.exit(0));
}

/** The built plugin beside one TypeScript, and the project in it. */
function sandboxOf(repo, version) {
  const root = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'library-import-')));
  writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'bench', private: true, dependencies: { typescript: version, zod: ZOD } }));
  execFileSync('npm', ['install', '--no-audit', '--no-fund', '--silent'], { cwd: root, stdio: 'inherit' });
  const modules = path.join(root, 'node_modules');
  for (const [folder, name] of [['core', 'neosyringe-core'], ['ui', 'neosyringe-ui'], ['neosyringe', 'neosyringe'], ['unplugin', 'neosyringe-plugin']]) {
    const target = path.join(modules, '@djodjonx', name);
    mkdirSync(target, { recursive: true });
    cpSync(path.join(repo, 'packages', folder, 'package.json'), path.join(target, 'package.json'));
    cpSync(path.join(repo, 'packages', folder, 'dist'), path.join(target, 'dist'), { recursive: true });
  }
  const own = path.join(repo, 'packages/unplugin/node_modules');
  for (const name of ['unplugin', 'esbuild', '@jridgewell/trace-mapping']) {
    mkdirSync(path.dirname(path.join(modules, name)), { recursive: true });
    symlinkSync(realpathSync(path.join(own, name)), path.join(modules, name), 'dir');
  }
  const project = path.join(root, 'backend');
  mkdirSync(project);
  const files = {
    'tsconfig.json': JSON.stringify({ compilerOptions: { target: 'ESNext', module: 'ESNext', moduleResolution: 'bundler', strict: true, skipLibCheck: true, noEmit: true }, include: ['*.ts'] }),
    'container.ts': "import { defineBuilderConfig } from '@djodjonx/neosyringe';\nexport class Logger {}\nexport const container = defineBuilderConfig({ injections: [{ token: Logger }] });\n",
    'service.ts': service('MARK0'),
    'main.ts': "export * from './container';\nexport * from './service';\n",
  };
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(project, name), text);
  return { root, project };
}

const median = (values) => {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

function bench(label, runs) {
  const repo = path.resolve(path.dirname(script), '../..');
  for (const version of TYPESCRIPTS) {
    const { root, project } = sandboxOf(repo, version);
    try {
      const copy = path.join(root, 'bench.mjs');
      cpSync(script, copy);
      const measured = Array.from({ length: runs }, () => JSON.parse(execFileSync(process.execPath, [copy, '--child', project], { encoding: 'utf8' })));
      for (const build of BUILDS) console.log(`| ${label} | ${version} | ${build} | ${runs} | ${median(measured.map((one) => one[build])).toFixed(0)} |`);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }
}

if (process.argv[2] === '--child') await child(process.argv[3]);
else bench(process.argv[2] ?? 'after', Number(process.argv[3] ?? 7));
