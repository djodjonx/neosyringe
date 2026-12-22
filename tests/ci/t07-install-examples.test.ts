import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { placeArchives } from './helpers/archives';
import { attemptsFor, forcedInstaller, installWorkspace, type WorkspaceInput } from './helpers/workspace-install';

// T07-1 (topic 07): the five bundler configs and the tsc + ts-patch one of examples/setup/ (the files the setup pages of docs/guide/setup/ include),
// written as the config file of a mini-project, and built by the real bundler against the packed archives
// of the product (the plugin, the runtime, core, ui, cli) installed by the real installer. The bundle is run: it prints
// the answer of the container. The bundler itself and TypeScript are linked from this repository's node_modules, as the
// B5 workspace does for TypeScript, so no registry is needed. The page shows the TypeScript step of each bundler (Vite reads
// TypeScript itself; Rollup: rollup-plugin-esbuild; webpack: esbuild-loader; Rspack: builtin:swc-loader), so the driver adds
// no TypeScript step: it adds only the entry, the output, the externals and the mode. The README shows the same snippets, and is built
// the same way. The Plugin options page (docs/api/plugin-options.md) holds no bundler block: it is read for its entry list and the Rolldown root rule. The esbuild snippet is a whole script (its import, its entry and its
// output file): the driver adds nothing.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const setup = path.join(root, 'examples/setup');
const pluginOptions = path.join(root, 'docs/api/plugin-options.md');
const readme = path.join(root, 'README.md');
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

/** The file of examples/setup/ that the setup page of each toolchain includes, by the label of the snippet. */
const SETUP_FILE: Record<string, string> = {
  Vite: 'vite/vite.config.ts',
  Rollup: 'rollup/rollup.config.js',
  Rolldown: 'rolldown/rolldown.config.js',
  Webpack: 'webpack/webpack.config.js',
  Rspack: 'rspack/rspack.config.js',
  esbuild: 'esbuild/esbuild.config.js',
  'tsc + ts-patch': 'tsc/tsconfig.json',
};

/** The config file of one toolchain, as the setup page includes it. */
function snippet(label: string): string {
  const file = SETUP_FILE[label];
  if (file === undefined) throw new Error(`examples/setup has no [${label}] config`);
  return readFileSync(path.join(setup, file), 'utf8');
}

/** The fence that follows `marker` in `file`: the `<summary>` of a README block. */
function fenceAfter(file: string, marker: RegExp): string {
  const text = readFileSync(file, 'utf8');
  const at = marker.exec(text);
  if (!at) throw new Error(`${path.basename(file)} has no ${marker}`);
  const found = /```\w*\n([\s\S]*?)```/.exec(text.slice(at.index + at[0].length));
  if (!found || found[1] === undefined) throw new Error(`${path.basename(file)} has no code block after ${marker}`);
  return found[1];
}

type Bundler = 'Rollup' | 'Webpack' | 'Rspack';

const PAGES: Record<'guide' | 'README', (bundler: Bundler) => string> = {
  guide: (bundler) => snippet(bundler),
  README: (bundler) => fenceAfter(readme, new RegExp(`<summary><strong>${bundler}</strong>[^\\n]*</summary>`)),
};

/** The lines of a snippet that are the TypeScript step and the plugin: `plugins:`, the `module.rules` entry and `resolve.extensions`. */
function stepLines(text: string): string[] {
  return text.split('\n').map((line) => line.trim()).filter((line) => /^(plugins|rules|resolve):/.test(line) || /^import .* from '(rollup-plugin-esbuild)'/.test(line));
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
      rolldown: modules('rolldown'),
      webpack: modules('webpack'),
      esbuild: modules('esbuild'),
      'rollup-plugin-esbuild': modules('rollup-plugin-esbuild'),
      'esbuild-loader': modules('esbuild-loader'),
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

/** The generated container is in the bundle (a minifier keeps strings; a member of a service has a short name, no token): the plugin ran. */
function expectContainer(file: string): void {
  const text = readFileSync(file, 'utf8');
  expect(text).toContain('Service not found or token not registered');
  // Sync initialize emits NEO_CONTAINER_BUSY only when reconfigurable (LifecycleEmitter.ts:796).
  expect(text).toContain('NEO_CONTAINER_DESTROYED');
}

/** A Rollup build of the page's config file: the driver adds the entry, the externals and the output, and no TypeScript step. */
function buildRollup(name: string, config: string): void {
  const dir = folder(name, 'module');
  write(path.join(dir, 'rollup.config.js'), config);
  write(path.join(dir, 'run.mjs'), `import { rollup } from 'rollup';
import config from './rollup.config.js';
const bundle = await rollup({ input: 'src/main.ts', external: [/^@djodjonx\\//], ...config });
await bundle.write({ file: 'dist/out.js', format: 'es' });
await bundle.close();
`);
  mustRun(process.execPath, ['run.mjs'], dir);
  expectContainer(path.join(dir, 'dist/out.js'));
  expect(answerOf(process.execPath, ['dist/out.js'], dir)).toBe(ANSWER);
}

/** A Rolldown build of the page's config file: the driver adds the entry, the externals and the output, and no TypeScript step. */
function buildRolldown(name: string, config: string): void {
  const dir = folder(name, 'module');
  write(path.join(dir, 'rolldown.config.js'), config);
  write(path.join(dir, 'run.mjs'), `import { rolldown } from 'rolldown';
import config from './rolldown.config.js';
const bundle = await rolldown({ ...config, input: 'src/main.ts', external: [/^@djodjonx\\//], logLevel: 'silent' });
await bundle.write({ file: 'dist/out.js', format: 'es' });
await bundle.close();
`);
  mustRun(process.execPath, ['run.mjs'], dir);
  expectContainer(path.join(dir, 'dist/out.js'));
  expect(answerOf(process.execPath, ['dist/out.js'], dir)).toBe(ANSWER);
}

/** A webpack build of the page's config file: the driver adds the entry, the output, the externals and the mode, and no loader. */
function buildWebpack(name: string, config: string): void {
  const dir = folder(name, 'commonjs');
  write(path.join(dir, 'webpack.config.js'), config);
  write(path.join(dir, 'run.cjs'), `const path = require('node:path');
const webpack = require('webpack');
const config = require('./webpack.config.js');
webpack({
  mode: 'production', target: 'node', context: __dirname, entry: './src/main.ts',
  externals: [/^@djodjonx\\//],
  infrastructureLogging: { level: 'error' },
  ...config,
  output: { path: path.join(__dirname, 'dist'), filename: 'out.cjs' },
}, (error, stats) => {
  if (error || stats?.hasErrors()) { console.error(error ?? stats.toString()); process.exit(1); }
});
`);
  mustRun(process.execPath, ['run.cjs'], dir);
  expectContainer(path.join(dir, 'dist/out.cjs'));
  expect(answerOf(process.execPath, ['dist/out.cjs'], dir)).toBe(ANSWER);
}

/** A Rspack build of the page's config file: the driver adds the entry, the output, the externals and the mode, and no loader. */
function buildRspack(name: string, config: string): void {
  const dir = folder(name, 'commonjs');
  write(path.join(dir, 'rspack.config.js'), config);
  write(path.join(dir, 'run.cjs'), `const path = require('node:path');
const { rspack } = require('@rspack/core');
const config = require('./rspack.config.js');
const compiler = rspack({
  mode: 'production', target: 'node', context: __dirname, entry: './src/main.ts',
  externals: [/^@djodjonx\\//],
  infrastructureLogging: { level: 'error' },
  ...config,
  output: { path: path.join(__dirname, 'dist'), filename: 'out.cjs' },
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
}

beforeAll(() => {
  ws = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-t07-install-')));
  mkdirSync(path.join(ws, 'archives'));
  placeArchives(path.join(ws, 'archives'), process.env.NEOSYRINGE_CANDIDATE, root, PUBLIC);
  installWorkspace(workspaceInput(), attemptsFor(forcedInstaller(process.env.NEOSYRINGE_WORKSPACE_INSTALLER)));
}, 240_000);

afterAll(() => {
  if (ws !== '') rmSync(ws, { recursive: true, force: true });
});

describe('T07 install examples', () => {
  it('T07-1 the installed CLI runs the plugin of the packed archive', () => {
    const pluginFrom = (dir: string): string => realpathSync(createRequire(path.join(dir, 'package.json')).resolve('@djodjonx/neosyringe-plugin'));
    expect(pluginFrom(realpathSync(path.join(ws, 'node_modules/@djodjonx/neosyringe-cli')))).toBe(pluginFrom(ws));
  });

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

  it('T07-1 the rollup snippet builds as the page writes it, with no TypeScript step added, and the bundle runs', () => {
    buildRollup('rollup', PAGES.guide('Rollup'));
  }, TEST_TIMEOUT);

  it('T07-1 the webpack snippet builds as the page writes it, with no loader added, and the bundle runs', () => {
    buildWebpack('webpack', PAGES.guide('Webpack'));
  }, TEST_TIMEOUT);

  it('T07-1 the rspack snippet builds as the page writes it, with no loader added, and the bundle runs', () => {
    buildRspack('rspack', PAGES.guide('Rspack'));
  }, TEST_TIMEOUT);

  it('T07-1 the rolldown snippet builds as the page writes it, with no TypeScript step added, and the bundle runs', () => {
    buildRolldown('rolldown', snippet('Rolldown'));
  }, TEST_TIMEOUT);

  it('T07-1 plugin-options.md lists .rolldown() and the Rolldown root rule', () => {
    const text = existsSync(pluginOptions) ? readFileSync(pluginOptions, 'utf8') : '';
    const entries = /^Every entry point \((.*?)\) takes/m.exec(text)?.[1] ?? '';
    expect(entries, 'the entry list names .rolldown()').toContain('.rolldown()');
    const project = /^## `?project`?\s*$([\s\S]*?)(?=^## )/m.exec(text)?.[1] ?? '';
    expect(project, 'the project option gives the Rolldown root').toMatch(/Rolldown[^;|]*working directory/);
  });

  it('T07-1 the README shows the same TypeScript step as the guide, and its snippets build', () => {
    for (const bundler of ['Rollup', 'Webpack', 'Rspack'] as const) {
      const expected = stepLines(PAGES.guide(bundler));
      expect(expected.some((line) => line.startsWith('plugins:')), `${bundler}: the guide shows a plugins line`).toBe(true);
      for (const page of ['README'] as const) {
        const text = PAGES[page](bundler);
        expect(stepLines(text), `${bundler}: ${page} shows the step of the guide`).toEqual(expected);
        const name = `${bundler.toLowerCase()}-${page.toLowerCase()}`;
        if (bundler === 'Rollup') buildRollup(name, text);
        else if (bundler === 'Webpack') buildWebpack(name, text);
        else buildRspack(name, text);
      }
    }
  }, TEST_TIMEOUT * 3);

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

  it('T07-1 L1b-P3 the tsc + ts-patch snippet compiles a mini-project from the archives with a patched copy of TypeScript, and the output runs', () => {
    const dir = folder('tspatch', 'module');
    // The example's tsconfig, as it writes it, is the base of the project's: the driver adds the options the page leaves to the reader.
    // `src/main.ts` is MAIN: `container.resolve(Greeter)`, the plain call the Quick start page shows.
    write(path.join(dir, 'tsconfig.page.json'), snippet('tsc + ts-patch'));
    write(path.join(dir, 'tsconfig.json'), JSON.stringify({
      extends: './tsconfig.page.json',
      compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'bundler', strict: true, skipLibCheck: true, types: [], outDir: 'dist' },
      include: ['src'],
    }));
    // The page's `prepare` script, `ts-patch install -s`, patches the TypeScript of the project. Here it patches a copy of this repository's TypeScript
    // that sits in the project (`--dir`), so the TypeScript of the repository is never touched. `--no-cache` keeps ts-patch from writing in its own folder.
    const prepare = /"prepare":\s*"([^"]+)"/.exec(readFileSync(path.join(setup, 'tsc/package.json'), 'utf8'))?.[1];
    expect(prepare, 'the example names a prepare script').toBe('ts-patch install -s');
    const typescript = path.join(dir, 'node_modules/typescript');
    cpSync(realpathSync(path.join(root, 'node_modules/typescript')), typescript, { recursive: true, dereference: true });
    const tsPatch = path.join(realpathSync(path.join(root, 'packages/unplugin/node_modules/ts-patch')), 'bin/ts-patch.js');
    mustRun(process.execPath, [tsPatch, 'install', '-s', '--no-cache', '--dir', typescript], dir);
    mustRun(process.execPath, [path.join(typescript, 'bin/tsc'), '-p', 'tsconfig.json'], dir);
    expectContainer(path.join(dir, 'dist/main.js'));
    expect(answerOf(process.execPath, ['dist/main.js'], dir)).toBe(ANSWER);
  }, TEST_TIMEOUT);
});
