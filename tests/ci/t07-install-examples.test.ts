import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { placeArchives } from './helpers/archives';
import { attemptsFor, forcedInstaller, installWorkspace, type WorkspaceInput } from './helpers/workspace-install';

// T07-1 (topic 07): the five bundler snippets and the tsc + ts-patch one of docs/guide/getting-started.md ("Configure Your Build"), read from the
// page itself, written as the config file of a mini-project, and built by the real bundler against the packed archives
// of the product (the plugin, the runtime, core, ui, cli) installed by the real installer. The bundle is run: it prints
// the answer of the container. The bundler itself and TypeScript are linked from this repository's node_modules, as the
// B5 workspace does for TypeScript, so no registry is needed. Vite, Rollup, Webpack and Rspack also need a way to read
// TypeScript that the page does not show (a loader, or the bundler's own): the driver adds only that, and the snippet is not
// edited. The esbuild snippet is a whole script (its import, its entry and its output file): the driver adds nothing.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const guide = path.join(root, 'docs/guide/getting-started.md');
const PUBLIC = ['neosyringe', 'core', 'ui', 'cli', 'unplugin'];
const TEST_TIMEOUT = 120_000;
const ANSWER = 'T07-ANSWER hello t07';

const MAIN = `import { defineBuilderConfig } from '@djodjonx/neosyringe';
class Greeter { greet(): string { return 'hello t07'; } }
export const container = defineBuilderConfig({ name: 'T07Install', injections: [{ token: Greeter }] });
console.log('T07-ANSWER', container.resolve(Greeter).greet());
`;

const TSCONFIG = JSON.stringify({
  compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'bundler', strict: true, skipLibCheck: true, types: [] },
  include: ['src'],
});

let ws = '';

/** The code block of the `[label]` tab of the "Configure Your Build" code group, as the page writes it. */
function snippet(label: string): string {
  const text = readFileSync(guide, 'utf8');
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const found = new RegExp('```\\w+ \\[' + escaped + '\\]\\n([\\s\\S]*?)```').exec(text);
  if (!found || found[1] === undefined) throw new Error(`getting-started.md has no [${label}] snippet`);
  return found[1];
}

function write(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

function run(command: string, args: readonly string[], cwd: string): { stdout: string; stderr: string; status: number | null } {
  const ran = spawnSync(command, args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, NODE_ENV: 'production' } });
  return { stdout: ran.stdout, stderr: ran.stderr, status: ran.status };
}

function mustRun(command: string, args: readonly string[], cwd: string): string {
  const ran = run(command, args, cwd);
  if (ran.status !== 0) throw new Error(`${command} ${args.join(' ')} failed in ${cwd}\n${ran.stdout}\n${ran.stderr}`);
  return ran.stdout;
}

function workspaceInput(): WorkspaceInput {
  const prefixes: Record<string, string> = {
    neosyringe: 'djodjonx-neosyringe-0',
    core: 'djodjonx-neosyringe-core-',
    ui: 'djodjonx-neosyringe-ui-',
    cli: 'djodjonx-neosyringe-cli-',
    unplugin: 'djodjonx-neosyringe-plugin-',
  };
  const files = readdirSync(path.join(ws, 'archives'));
  const archive = (name: string): string => path.join(ws, 'archives', files.find((file) => file.startsWith(prefixes[name] ?? '\0')) ?? '');
  const modules = (name: string): string => realpathSync(path.join(root, 'packages/unplugin/node_modules', name));
  return {
    dir: ws,
    archives: {
      '@djodjonx/neosyringe': archive('neosyringe'),
      '@djodjonx/neosyringe-core': archive('core'),
      '@djodjonx/neosyringe-ui': archive('ui'),
      '@djodjonx/neosyringe-cli': archive('cli'),
      '@djodjonx/neosyringe-plugin': archive('unplugin'),
    },
    overridden: ['@djodjonx/neosyringe-core', '@djodjonx/neosyringe-ui'],
    linked: {
      typescript: path.join(root, 'node_modules/typescript'),
      vite: modules('vite'),
      rollup: modules('rollup'),
      webpack: modules('webpack'),
      esbuild: modules('esbuild'),
      '@rspack/core': modules('@rspack/core'),
    },
    workspaces: ['packages/*'],
  };
}

/** A folder of the mini-project: its own package type, a tsconfig and the container. */
function folder(name: string, type: 'module' | 'commonjs'): string {
  const dir = path.join(ws, 'projects', name);
  write(path.join(dir, 'package.json'), JSON.stringify({ name: `t07-${name}`, private: true, type }));
  write(path.join(dir, 'tsconfig.json'), TSCONFIG);
  write(path.join(dir, 'src/main.ts'), MAIN);
  return dir;
}

function answerOf(command: string, args: readonly string[], cwd: string): string {
  return mustRun(command, args, cwd).split('\n').find((line) => line.startsWith('T07-ANSWER')) ?? '';
}

/** The generated container is in the bundle (a minifier keeps method names and strings): the plugin ran. */
function expectContainer(file: string): void {
  const text = readFileSync(file, 'utf8');
  expect(text).toContain('_get_Greeter_');
  expect(text).toContain('NEO_CONTAINER_BUSY');
}

beforeAll(() => {
  ws = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-t07-install-')));
  mkdirSync(path.join(ws, 'archives'));
  placeArchives(path.join(ws, 'archives'), process.env.NEOSYRINGE_CANDIDATE, root, PUBLIC);
  installWorkspace(workspaceInput(), attemptsFor(forcedInstaller(process.env.NEOSYRINGE_WORKSPACE_INSTALLER)));
  // TypeScript for the bundlers that have no loader of their own: the same esbuild call for webpack and rspack.
  write(path.join(ws, 'ts-loader.cjs'), "const { transformSync } = require('esbuild');\nmodule.exports = function (source) { return transformSync(source, { loader: 'ts', format: 'esm', target: 'es2022' }).code; };\n");
}, 240_000);

afterAll(() => {
  if (ws !== '') rmSync(ws, { recursive: true, force: true });
});

describe('T07 install examples', () => {
  it('T07-1 the vite snippet builds a mini-project from the archives and the bundle runs', () => {
    const dir = folder('vite', 'module');
    write(path.join(dir, 'vite.config.ts'), snippet('Vite'));
    write(path.join(dir, 'index.html'), '<!doctype html><html><body><script type="module" src="/src/main.ts"></script></body></html>\n');
    mustRun(process.execPath, [path.join(ws, 'node_modules/vite/bin/vite.js'), 'build', '--logLevel', 'error'], dir);
    const assets = readdirSync(path.join(dir, 'dist/assets')).filter((file) => file.endsWith('.js'));
    expect(assets).toHaveLength(1);
    const bundle = path.join(dir, 'dist/assets', assets[0] ?? '');
    expectContainer(bundle);
    // A Vite page bundle is for a browser: it only asks the document whether it supports modulepreload.
    const prelude = "globalThis.document = { createElement: () => ({ relList: { supports: () => true } }), querySelectorAll: () => [] };";
    expect(answerOf(process.execPath, ['--input-type=module', '-e', `${prelude} await import(${JSON.stringify(pathToFileURL(bundle).href)});`], dir)).toBe(ANSWER);
  }, TEST_TIMEOUT);

  it('T07-1 the rollup snippet builds a mini-project from the archives and the bundle runs', () => {
    const dir = folder('rollup', 'module');
    write(path.join(dir, 'rollup.config.js'), snippet('Rollup'));
    write(path.join(dir, 'run.mjs'), `import { rollup } from 'rollup';
import { transform } from 'esbuild';
import config from './rollup.config.js';
const strip = { name: 'strip-typescript', transform: async (code, id) => (id.endsWith('.ts') ? { code: (await transform(code, { loader: 'ts', target: 'es2022' })).code, map: null } : null) };
const bundle = await rollup({ input: 'src/main.ts', external: [/^@djodjonx\\//], ...config, plugins: [...config.plugins, strip] });
await bundle.write({ file: 'dist/out.js', format: 'es' });
await bundle.close();
`);
    mustRun(process.execPath, ['run.mjs'], dir);
    expectContainer(path.join(dir, 'dist/out.js'));
    expect(answerOf(process.execPath, ['dist/out.js'], dir)).toBe(ANSWER);
  }, TEST_TIMEOUT);

  it('T07-1 the webpack snippet builds a mini-project from the archives and the bundle runs', () => {
    const dir = folder('webpack', 'commonjs');
    write(path.join(dir, 'webpack.config.js'), snippet('Webpack'));
    write(path.join(dir, 'run.cjs'), `const path = require('node:path');
const webpack = require('webpack');
const config = require('./webpack.config.js');
webpack({
  mode: 'production', target: 'node', context: __dirname, entry: './src/main.ts',
  output: { path: path.join(__dirname, 'dist'), filename: 'out.cjs' },
  resolve: { extensions: ['.ts', '.js'] },
  module: { rules: [{ test: /\\.ts$/, loader: path.join(__dirname, '../../ts-loader.cjs') }] },
  externals: [/^@djodjonx\\//],
  infrastructureLogging: { level: 'error' },
  ...config,
}, (error, stats) => {
  if (error || stats?.hasErrors()) { console.error(error ?? stats.toString()); process.exit(1); }
});
`);
    mustRun(process.execPath, ['run.cjs'], dir);
    expectContainer(path.join(dir, 'dist/out.cjs'));
    expect(answerOf(process.execPath, ['dist/out.cjs'], dir)).toBe(ANSWER);
  }, TEST_TIMEOUT);

  it('T07-1 the rspack snippet builds a mini-project from the archives and the bundle runs', () => {
    const dir = folder('rspack', 'commonjs');
    write(path.join(dir, 'rspack.config.js'), snippet('Rspack'));
    write(path.join(dir, 'run.cjs'), `const path = require('node:path');
const { rspack } = require('@rspack/core');
const config = require('./rspack.config.js');
const compiler = rspack({
  mode: 'production', target: 'node', context: __dirname, entry: './src/main.ts',
  output: { path: path.join(__dirname, 'dist'), filename: 'out.cjs' },
  resolve: { extensions: ['.ts', '.js'] },
  module: { rules: [{ test: /\\.ts$/, loader: path.join(__dirname, '../../ts-loader.cjs') }] },
  externals: [/^@djodjonx\\//],
  infrastructureLogging: { level: 'error' },
  ...config,
});
compiler.run((error, stats) => {
  compiler.close(() => {
    if (error || stats?.hasErrors()) { console.error(error ?? stats.toString()); process.exit(1); }
  });
});
`);
    mustRun(process.execPath, ['run.cjs'], dir);
    expectContainer(path.join(dir, 'dist/out.cjs'));
    expect(answerOf(process.execPath, ['dist/out.cjs'], dir)).toBe(ANSWER);
  }, TEST_TIMEOUT);

  it('T07-1 the esbuild snippet runs as the page writes it, with nothing injected, and the bundle runs', () => {
    const dir = folder('esbuild', 'module');
    // The page's file, byte for byte, run by node: it imports esbuild and the plugin itself and builds the entry it names.
    write(path.join(dir, 'esbuild.config.js'), snippet('esbuild'));
    const built = run(process.execPath, ['esbuild.config.js'], dir);
    expect(built.status, `${built.stdout}\n${built.stderr}`).toBe(0);
    const outfile = /outfile:\s*'([^']+)'/.exec(snippet('esbuild'))?.[1];
    expect(outfile, 'the page names the output file of the build').toBeDefined();
    expectContainer(path.join(dir, outfile ?? ''));
    expect(answerOf(process.execPath, [outfile ?? ''], dir)).toBe(ANSWER);
  }, TEST_TIMEOUT);

  it('T07-1 the tsc + ts-patch snippet compiles a mini-project from the archives with a patched copy of TypeScript, and the output runs', () => {
    const dir = folder('tspatch', 'module');
    // The page's tsconfig, as it writes it (a comment included), is the base of the project's: the driver adds the options the page leaves to the reader.
    write(path.join(dir, 'tsconfig.page.json'), snippet('tsc + ts-patch'));
    // With the transformer, `container` is the generated class and `resolve(Greeter)` has no type to infer: this project names it (see the report, NOT DONE).
    write(path.join(dir, 'src/main.ts'), MAIN.replace('container.resolve(Greeter)', 'container.resolve<Greeter>(Greeter)'));
    write(path.join(dir, 'tsconfig.json'), JSON.stringify({
      extends: './tsconfig.page.json',
      compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'bundler', strict: true, skipLibCheck: true, types: [], outDir: 'dist' },
      include: ['src'],
    }));
    // The page's `prepare` script, `ts-patch install -s`, patches the TypeScript of the project. Here it patches a copy of this repository's TypeScript
    // that sits in the project (`--dir`), so the TypeScript of the repository is never touched. `--no-cache` keeps ts-patch from writing in its own folder.
    const prepare = /"prepare":\s*"([^"]+)"/.exec(readFileSync(guide, 'utf8'))?.[1];
    expect(prepare, 'the page names a prepare script').toBe('ts-patch install -s');
    const typescript = path.join(dir, 'node_modules/typescript');
    cpSync(realpathSync(path.join(root, 'node_modules/typescript')), typescript, { recursive: true, dereference: true });
    const tsPatch = path.join(realpathSync(path.join(root, 'packages/unplugin/node_modules/ts-patch')), 'bin/ts-patch.js');
    mustRun(process.execPath, [tsPatch, 'install', '-s', '--no-cache', '--dir', typescript], dir);
    mustRun(process.execPath, [path.join(typescript, 'bin/tsc'), '-p', 'tsconfig.json'], dir);
    expectContainer(path.join(dir, 'dist/main.js'));
    expect(answerOf(process.execPath, ['dist/main.js'], dir)).toBe(ANSWER);
  }, TEST_TIMEOUT);
});
