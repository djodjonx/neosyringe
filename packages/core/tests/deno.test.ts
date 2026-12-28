import type { SpawnSyncReturns } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as ts from 'typescript';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Analyzer } from '../src/analyzer/Analyzer';
import { HashUtils } from '../src/analyzer/shared/HashUtils';
import { createClassicBinding } from '../src/bindings/typescript-classic';
import { createDenoInfo } from '../src/bindings/typescript-classic/denoInfo';
import { createNativeBinding } from '../src/bindings/typescript-native';
import type { ProjectInput } from '../src/compiler';
import { Generator, type GeneratorOptions } from '../src/generator/Generator';

/**
 * A project configured only by `deno.json`, read with the real reader, compiler and analyzer. Only `spawnSync` is replaced: it
 * answers what `deno --version` and `deno info --json` answer. The shape of each answer is the one recorded on Deno 2.9.9; its
 * cache paths are files of a temporary folder.
 */

const deno = vi.hoisted(() => ({
  /** The imported files of each `deno info` call, and the length of its last argument. */
  calls: [] as { files: string[]; length: number }[],
  /** Each process started: the command and its first argument. */
  spawned: [] as string[],
  info: undefined as undefined | ((call: number) => { status?: number; stdout: string; stderr?: string }),
}));
// The setup file of the package loads the sources before the mock below: without this, they keep the real `spawnSync`.
vi.hoisted(() => {
  vi.resetModules();
});

vi.mock('node:child_process', async (actual) => {
  const real = await actual<typeof import('node:child_process')>();
  const answer = (status: number, stdout: string, stderr = ''): SpawnSyncReturns<string> =>
    ({ pid: 1, status, signal: null, stdout, stderr, output: [null, stdout, stderr] });
  return {
    ...real,
    spawnSync: (command: string, args: readonly string[]) => {
      deno.spawned.push(`${command} ${args[0] ?? ''}`);
      if (args[0] === '--version') return answer(0, 'deno 2.9.9 (stable, release, x86_64-unknown-linux-gnu)\n');
      const asked = args.at(-1) ?? '';
      const imports = decodeURIComponent(asked.slice(asked.indexOf(',') + 1));
      deno.calls.push({ files: [...imports.matchAll(/import "([^"]+)";/g)].map((match) => match[1] ?? ''), length: asked.length });
      if (deno.info === undefined) throw new Error(`no recorded answer for ${command} ${args.join(' ')}`);
      const recorded = deno.info(deno.calls.length);
      return answer(recorded.status ?? 0, recorded.stdout, recorded.stderr);
    },
  };
});

let scratch = '';
beforeEach(() => {
  // `.native` expands the 8.3 short names of a Windows runner.
  scratch = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'neo-deno-'))).replace(/\\/g, '/');
  deno.calls.length = 0;
  deno.spawned.length = 0;
  deno.info = undefined;
});
afterEach(() => {
  rmSync(scratch, { recursive: true, force: true });
  vi.unstubAllGlobals();
});

function write(folder: string, files: Readonly<Record<string, string>>): string {
  const directory = `${scratch}/${folder}`;
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(`${directory}/${name}`), { recursive: true });
    writeFileSync(`${directory}/${name}`, text);
  }
  return directory;
}

const url = (file: string): string => pathToFileURL(file).href;

// The answer of `deno info --json`.

/** A module of the project or of JSR: `to` is the URL an import goes to, or `!` and the reason it goes nowhere. */
function esm(specifier: string, local: string, imports: Readonly<Record<string, string>>): object {
  const dependencies = Object.entries(imports).map(([name, to]) => ({ specifier: name, code: to.startsWith('!') ? { error: to.slice(1) } : { specifier: to } }));
  return { kind: 'esm', specifier, local, dependencies };
}

const source = (file: string, imports: Readonly<Record<string, string>>): object => esm(url(file), file, imports);

interface Installed {
  readonly id: string;
  readonly folder: string;
  readonly dependencies: readonly string[];
}

/** An npm package of the cache of Deno: its files, under `<cache>/<name>/<version>`. */
function npmPackage(name: string, version: string, files: Readonly<Record<string, string>>, dependencies: readonly string[] = [], manifest: object = {}): Installed {
  const folder = write(`cache/npm/${name}/${version}`, { 'package.json': JSON.stringify({ name, version, types: 'index.d.ts', ...manifest }), ...files });
  return { id: `${name}@${version}`, folder, dependencies };
}

function answered(input: { modules: readonly object[]; npm?: readonly Installed[]; redirects?: Readonly<Record<string, string>> }): { stdout: string } {
  const npm = input.npm ?? [];
  const nameOf = (id: string): string => id.slice(0, id.lastIndexOf('@'));
  return {
    stdout: JSON.stringify({
      version: 1,
      roots: [],
      modules: [...input.modules, ...npm.map((pack) => ({ kind: 'npm', specifier: `npm:/${pack.id}`, npmPackage: pack.id }))],
      redirects: { ...Object.fromEntries(npm.map((pack) => [`npm:${pack.id}`, `npm:/${pack.id}`])), ...input.redirects },
      npmPackages: Object.fromEntries(npm.map((pack) => [pack.id, {
        name: nameOf(pack.id),
        version: pack.id.slice(pack.id.lastIndexOf('@') + 1),
        dependencies: pack.dependencies,
        registryUrl: 'https://registry.npmjs.org/',
        localPath: pack.folder,
      }])),
    }),
  };
}

const MARKERS = [
  'export declare function defineBuilderConfig<T>(config: T): T;',
  'export declare function definePartialConfig<T>(config: T): T;',
  'export declare function useInterface<T>(): { readonly __brand: T };',
  'export interface Container { resolve<T>(token: unknown): T }',
  '',
].join('\n');

/** The NeoSyringe package of the cache: its marker functions are all the analysis reads. */
const neosyringe = (): Installed => npmPackage('@djodjonx/neosyringe', '1.0.0', { 'index.d.ts': MARKERS });
const NEO = '@djodjonx/neosyringe';
const NEO_URL = 'npm:@djodjonx/neosyringe@1.0.0';

const container = (imports: string, injections: string): string =>
  `import { defineBuilderConfig, useInterface } from '${NEO}';\n${imports}\nexport const container = defineBuilderConfig({ name: 'App', injections: [${injections}] });\n`;

// The CI coverage job reads the default libraries, mostly the DOM, 4 to 5 times slower: no test here uses a DOM type.
const LIB = ['esnext'];
const denoJson = (extra: object = {}): string => JSON.stringify({ imports: { [NEO]: `npm:${NEO}` }, compilerOptions: { lib: LIB }, ...extra });

const binding = () => createClassicBinding(ts);

/** What a build reads of the project of `cwd`: the errors of every file and the token ids of every container. */
function analysed(cwd: string, input: Partial<ProjectInput> = {}) {
  const classic = binding();
  const project = classic.resolveProject({ cwd, ...input });
  const view = classic.openView(project);
  try {
    const analyzer = new Analyzer(view, { root: project.root, validation: 'strict' });
    const diagnostics = analyzer.extractAllErrors();
    const errors = diagnostics.map((error) => error.message);
    const ids = analyzer.extractAll().flatMap((graph) => [...graph.nodes.keys()]).sort();
    return { project, diagnostics, errors, ids, resolve: (specifier: string, from: string) => classic.resolveModule(specifier, `${project.root.replace(/\\/g, '/')}/${from}`, project) };
  } finally {
    view.close();
  }
}

it('unused import', () => {
  const imports = "import { Gone } from 'gone-pkg';\nimport { Far } from 'https://example.invalid/far.ts';\nexport class Service {}";
  const root = write('app', { 'deno.json': denoJson(), 'c.ts': container(imports, '{ token: Service }') });
  const neo = neosyringe();
  deno.info = () => answered({
    modules: [source(`${root}/c.ts`, { [NEO]: NEO_URL, 'gone-pkg': '!Import "gone-pkg" not a dependency', 'https://example.invalid/far.ts': 'https://example.invalid/far.ts' })],
    npm: [neo],
  });

  const read = analysed(root);

  expect(read.errors).toEqual([]);
  expect(read.ids).toHaveLength(1);
  expect(deno.calls).toHaveLength(1);
});

it('tsconfig wins, project takes deno.json', () => {
  const tsconfig = JSON.stringify({ compilerOptions: { strict: false, noEmit: true, lib: LIB }, include: ['*.ts'] });
  const own = write('own', { 'deno.json': denoJson(), 'tsconfig.json': tsconfig, 'c.ts': 'export class Service {}\n' });
  write('parent', { 'tsconfig.json': JSON.stringify({ compilerOptions: { strict: false, noEmit: true, lib: LIB }, include: ['**/*.ts'] }) });
  const child = write('parent/child', { 'deno.json': denoJson(), 'c.ts': "import 'left-pad';\n" });

  const beside = analysed(own);
  const below = analysed(child);
  expect(beside.project.configPath.replace(/\\/g, '/')).toBe(`${own}/tsconfig.json`);
  expect(below.project.configPath.replace(/\\/g, '/')).toBe(`${scratch}/parent/tsconfig.json`);
  expect(deno.calls, '`deno` is never asked for a tsconfig project').toEqual([]);

  const given = binding().resolveProject({ cwd: own, project: 'deno.json' });
  expect(given.configPath.replace(/\\/g, '/')).toBe(`${own}/deno.json`);
  expect((given.options as ts.CompilerOptions).strict).toBe(true);
});

it('jsonc project', () => {
  const config = '{\n  // the options of Deno\n  "compilerOptions": { "lib": ["deno.ns", "deno.unstable"], "jsx": "precompile", "jsxImportSourceTypes": "x" },\n  "exclude": ["skipped/", "!skipped/kept.ts"],\n}\n';
  const root = write('app', { 'deno.jsonc': config, 'c.ts': 'export const c = 1;\n', 'skipped/no.ts': 'export const no = 1;\n' });

  const project = binding().resolveProject({ cwd: root, project: 'deno.jsonc' });
  const options = project.options as ts.CompilerOptions;

  expect(project.parseErrors).toEqual([]);
  expect(options.strict).toBe(true);
  expect(options.lib).toEqual(['lib.esnext.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts', 'lib.dom.asynciterable.d.ts']);
  expect(options.moduleResolution).toBe(ts.ModuleResolutionKind.Bundler);
  expect(project.fileNames.map((file) => file.replace(/\\/g, '/'))).toEqual([`${root}/c.ts`]);
});

it('subpath', () => {
  const root = write('app', { 'deno.json': denoJson(), 'c.ts': "import { Tool } from '@acme/kit/tools';\n" });
  const kit = npmPackage('@acme/kit', '2.1.0', { 'types/tools.d.ts': 'export declare class Tool {}\n' }, [], { exports: { './tools': { types: './types/tools.d.ts' } } });
  deno.info = () => answered({ modules: [source(`${root}/c.ts`, { '@acme/kit/tools': 'npm:/@acme/kit@2.1.0/tools' })], npm: [kit], redirects: {} });

  const file = analysed(root).resolve('@acme/kit/tools', 'c.ts');

  expect(file).toBe(`${root}/node_modules/.deno/@acme+kit@2.1.0/node_modules/@acme/kit/types/tools.d.ts`);
});

it('npm types', () => {
  // No `compilerOptions`: the default libraries of a Deno project are loaded for real here.
  const root = write('app', { 'deno.json': denoJson({ compilerOptions: undefined }), 'c.ts': container("import log from 'log';", '') });
  const neo = neosyringe();
  const packages = [
    neo,
    npmPackage('log', '4.0.0', { 'index.js': 'export default () => {};\n' }, [], { types: undefined }),
    npmPackage('@types/log', '4.1.0', { 'index.d.ts': "import type { Span } from 'ms';\ndeclare function log(span: Span): void;\nexport default log;\n" }, ['@types/ms@2.0.0', 'level@1.0.0']),
    npmPackage('@types/ms', '2.0.0', { 'index.d.ts': 'export type Span = number;\n' }),
    npmPackage('level', '1.0.0', { 'index.d.ts': 'export type Level = number;\n' }),
  ];
  deno.info = () => answered({ modules: [source(`${root}/c.ts`, { [NEO]: NEO_URL, log: 'npm:log@4.0.0' })], npm: packages });

  const read = analysed(root);
  const types = read.resolve('log', 'c.ts');
  const from = types?.slice(read.project.root.length + 1) ?? '';
  const transitive = read.resolve('ms', from);

  expect(types).toBe(`${root}/node_modules/.deno/@types+log@4.1.0/node_modules/@types/log/index.d.ts`);
  expect(transitive).toBe(`${root}/node_modules/.deno/@types+ms@2.0.0/node_modules/@types/ms/index.d.ts`);
  // A dependency that is not a type package is only found through its link.
  expect(read.resolve('level', from)).toBe(`${root}/node_modules/.deno/level@1.0.0/node_modules/level/index.d.ts`);
});

const HEAP = 'export class BinaryHeap { push(_item: number): void {} }\n';
const HEAP_URL = 'https://jsr.io/@std/data-structures/1.1.3/binary_heap.ts';
const ORDER_URL = 'https://jsr.io/@std/data-structures/1.1.3/comparators.ts';

/** The two modules of a JSR package in the cache of Deno: files with no name and no extension. */
function jsrModules(): object[] {
  const cache = write('cache/remote', { a1: `import { order } from './comparators.ts';\n${HEAP}`, b2: 'export const order = 1;\n' });
  return [esm(HEAP_URL, `${cache}/a1`, { './comparators.ts': ORDER_URL }), esm(ORDER_URL, `${cache}/b2`, {})];
}

it('redirects', () => {
  const root = write('app', { 'deno.json': denoJson(), 'c.ts': "import { BinaryHeap } from '@std/data-structures/binary-heap';\n" });
  const mapped = 'jsr:/@std/data-structures@%5E1.0.0/binary-heap';
  deno.info = () => answered({ modules: [source(`${root}/c.ts`, { '@std/data-structures/binary-heap': mapped }), ...jsrModules()], redirects: { [mapped]: HEAP_URL } });

  const read = analysed(root);
  const base = `node_modules/.deno/@std+data-structures@1.1.3/node_modules/@std/data-structures`;
  const file = read.resolve('@std/data-structures/binary-heap', 'c.ts');

  expect(file).toBe(`${root}/${base}/binary_heap.ts`);
  expect(read.resolve('./comparators.ts', `${base}/binary_heap.ts`)).toBe(`${root}/${base}/comparators.ts`);
});

it('edited file', () => {
  const root = write('app', { 'deno.json': denoJson(), 'c.ts': "import 'one';\n" });
  const one = npmPackage('one', '1.0.0', { 'index.d.ts': 'export declare class One {}\n' });
  const two = npmPackage('two', '1.0.0', { 'index.d.ts': 'export declare class Two {}\n' });
  deno.info = (call) => answered({
    modules: [source(`${root}/c.ts`, call === 1 ? { one: 'npm:one@1.0.0' } : { one: 'npm:one@1.0.0', two: 'npm:two@1.0.0' })],
    npm: [one, two],
  });
  const classic = binding();
  const project = classic.resolveProject({ cwd: root });
  const resolve = (specifier: string): string | undefined => classic.resolveModule(specifier, `${root}/c.ts`, project);

  expect(resolve('one')).toContain('/node_modules/.deno/one@1.0.0/');
  expect(resolve('two')).toBeUndefined();
  expect(deno.calls, 'a text that did not change is not asked twice').toHaveLength(1);
  writeFileSync(`${root}/c.ts`, "import 'one';\nimport 'two';\n");

  expect(resolve('two')).toBe(`${root}/node_modules/.deno/two@1.0.0/node_modules/two/index.d.ts`);
  expect(deno.calls).toHaveLength(2);
});

it('Windows paths', () => {
  const root = write('app', { 'deno.json': denoJson(), 'c.ts': "import { BinaryHeap } from 'jsr:@std/data-structures@1/binary-heap';\nimport 'one';\n" });
  const one = npmPackage('one', '1.0.0', { 'index.d.ts': 'export declare class One {}\n' });
  const windows = (file: string): string => file.replace(/\//g, '\\');
  const modules = jsrModules().map((module) => ({ ...module, local: windows((module as { local: string }).local) }));
  deno.info = () => answered({
    modules: [{ ...source(`${root}/c.ts`, { 'jsr:@std/data-structures@1/binary-heap': HEAP_URL, one: 'npm:one@1.0.0' }), local: windows(`${root}/c.ts`) }, ...modules],
    npm: [{ ...one, folder: windows(one.folder) }],
  });

  const read = analysed(root);
  const jsr = read.resolve('jsr:@std/data-structures@1/binary-heap', 'c.ts');
  const npm = read.resolve('one', 'c.ts');

  expect(jsr).toBe(`${root}/node_modules/.deno/@std+data-structures@1.1.3/node_modules/@std/data-structures/binary_heap.ts`);
  expect(npm).toBe(`${root}/node_modules/.deno/one@1.0.0/node_modules/one/index.d.ts`);
});

const HEAP_CONTAINER = (specifier: string): string => container(
  `import { BinaryHeap } from '${specifier}';\nexport class Queue { constructor(readonly heap: BinaryHeap) {} }`,
  '{ token: BinaryHeap, provider: () => new BinaryHeap(), useFactory: true, dependencies: [] }, { token: Queue }',
);

it('inline jsr', () => {
  const specifier = 'jsr:@std/data-structures@^1.0.0/binary-heap';
  const root = write('app', { 'deno.json': denoJson(), 'c.ts': HEAP_CONTAINER(specifier) });
  const neo = neosyringe();
  deno.info = () => answered({
    modules: [source(`${root}/c.ts`, { [NEO]: NEO_URL, [specifier]: specifier }), ...jsrModules()],
    npm: [neo],
    redirects: { [specifier]: HEAP_URL },
  });

  const read = analysed(root);

  expect(read.errors).toEqual([]);
  expect(read.ids.filter((id) => id.startsWith('BinaryHeap_'))).toHaveLength(1);
});

it('identity', () => {
  const root = write('app', { 'deno.json': denoJson(), 'c.ts': HEAP_CONTAINER('@std/data-structures/binary_heap.ts') });
  const neo = neosyringe();
  deno.info = () => answered({
    modules: [source(`${root}/c.ts`, { [NEO]: NEO_URL, '@std/data-structures/binary_heap.ts': HEAP_URL }), ...jsrModules()],
    npm: [neo],
  });
  // The same package installed in a `node_modules`, under another version, read with a tsconfig.
  const installed = write('installed', {
    'tsconfig.json': JSON.stringify({ compilerOptions: { strict: true, noEmit: true, moduleResolution: 'bundler', module: 'esnext', target: 'esnext', lib: LIB, allowImportingTsExtensions: true }, include: ['c.ts'] }),
    'c.ts': HEAP_CONTAINER('@std/data-structures/binary_heap.ts'),
    'node_modules/@std/data-structures/package.json': JSON.stringify({ name: '@std/data-structures', version: '9.9.9' }),
    'node_modules/@std/data-structures/binary_heap.ts': HEAP,
    [`node_modules/${NEO}/package.json`]: JSON.stringify({ name: NEO, version: '1.0.0', types: 'index.d.ts' }),
    [`node_modules/${NEO}/index.d.ts`]: MARKERS,
  });

  const fromDeno = analysed(root);
  const fromNode = analysed(installed);

  expect(fromNode.ids).toHaveLength(2);
  expect(fromDeno.ids).toEqual(fromNode.ids);
});

const native = async () => {
  const [sync, ast, is, fs] = await Promise.all([
    import('typescript-native/sync'),
    import('typescript-native/ast'),
    import('typescript-native/ast/is'),
    import('typescript-native/fs'),
  ]);
  return createNativeBinding({ sync, ast, is, fs });
};

const NOT_ON_SEVEN = /deno\.json.*TypeScript 5\.9 or 6\.0/s;

it('found deno.json', async () => {
  const root = write('app', { 'deno.json': denoJson(), 'c.ts': 'export const c = 1;\n' });
  const seven = await native();
  try {
    expect(() => seven.resolveProject({ cwd: root })).toThrow(NOT_ON_SEVEN);
  } finally {
    seven.close?.();
  }
});

it('given deno.json', async () => {
  const root = write('app', { 'deno.jsonc': denoJson(), 'tsconfig.json': '{ "include": ["c.ts"] }', 'c.ts': 'export const c = 1;\n' });
  const seven = await native();
  try {
    expect(() => seven.resolveProject({ cwd: root, project: 'deno.jsonc' })).toThrow(NOT_ON_SEVEN);
  } finally {
    seven.close?.();
  }
});

it('config chain', () => {
  const root = write('app', { 'deno.json': '{ "importMap": "./maps/imports.json" }', 'maps/imports.json': '{ "imports": {} }', 'deno.lock': '{ "version": "5" }' });

  const chain = binding().configChain(`${root}/deno.json`);

  expect(chain.map((read) => [read.file.replace(/\\/g, '/'), read.text])).toEqual([
    [`${root}/deno.json`, '{ "importMap": "./maps/imports.json" }'],
    [`${root}/maps/imports.json`, '{ "imports": {} }'],
    [`${root}/deno.lock`, '{ "version": "5" }'],
  ]);
});

/** A project whose one import needs `deno info`. */
const needsDeno = (): string => write('app', { 'deno.json': denoJson(), 'c.ts': "import 'one';\n" });

const thrownBy = (run: () => unknown): Error => {
  try {
    run();
  } catch (error) {
    return error as Error;
  }
  throw new Error('nothing was thrown');
};

it('failed status', () => {
  const root = needsDeno();
  deno.info = () => ({ status: 1, stdout: '', stderr: 'error: Integrity check failed' });

  const error = thrownBy(() => analysed(root));

  expect(error.message).toMatch(/^\[NeoSyringe\] `deno info` failed.*Integrity check failed/s);
});

it('bad JSON', () => {
  const root = needsDeno();
  deno.info = () => ({ stdout: 'Download https://example.invalid' });

  const error = thrownBy(() => analysed(root));

  expect(error.message).toContain('[NeoSyringe] `deno info` did not answer JSON');
  expect(error.cause).toBeInstanceOf(SyntaxError);
});

it('bad version', () => {
  const root = needsDeno();
  deno.info = () => ({ stdout: JSON.stringify({ version: 2, modules: [] }) });

  const error = thrownBy(() => analysed(root));

  expect(error.message).toContain('[NeoSyringe] `deno info` answered version 2: NeoSyringe reads version 1');
});

/** What one argument of a process holds: 128 KB on Linux, and a whole command line holds less on Windows. */
const ARGUMENT = process.platform === 'win32' ? 32_000 : 131_072;

it('long list', () => {
  const files = (count: number): Record<string, string> => Object.fromEntries(Array.from({ length: count }, (_, index) =>
    [`src/${'m'.repeat(80)}${index}.ts`, `import 'one';\nexport const value${index} = ${index};\n`]));
  const one = npmPackage('one', '1.0.0', { 'index.d.ts': 'export declare class One {}\n' });
  /** Each call answers for the files it is asked about, and no other. */
  const perCall = (): void => {
    deno.info = (call) => answered({ modules: (deno.calls[call - 1]?.files ?? []).map((file) => esm(file, file, { one: 'npm:one@1.0.0' })), npm: [one] });
  };
  const resolvedIn = (folder: string, count: number): (string | undefined)[] => {
    const root = write(folder, { 'deno.json': denoJson(), ...files(count) });
    const classic = binding();
    const project = classic.resolveProject({ cwd: root });
    return Object.keys(files(count)).map((file) => classic.resolveModule('one', `${root}/${file}`, project));
  };

  perCall();
  const under = resolvedIn('under', Math.floor(ARGUMENT / 700));
  expect(deno.calls).toHaveLength(1);
  expect(under.every((file) => file !== undefined)).toBe(true);

  deno.calls.length = 0;
  const count = Math.ceil(ARGUMENT / 150);
  const over = resolvedIn('over', count);

  expect(deno.calls.length).toBeGreaterThan(1);
  expect(Math.max(...deno.calls.map((call) => call.length))).toBeLessThan(ARGUMENT);
  expect(new Set(deno.calls.flatMap((call) => call.files)).size).toBe(count);
  expect(over.every((file) => file?.endsWith('/node_modules/one/index.d.ts'))).toBe(true);
}, 60_000);

it('two versions', () => {
  const root = write('app', { 'deno.json': denoJson(), 'c.ts': container("import { Thing as Old } from 'old';\nimport { Thing as New } from 'new';", '{ token: Old }, { token: New }') });
  const neo = neosyringe();
  const packages = ['1.0.0', '2.0.0'].map((version) => npmPackage('thing', version, { 'index.d.ts': 'export declare class Thing {}\n' }));
  deno.info = () => answered({ modules: [source(`${root}/c.ts`, { [NEO]: NEO_URL, old: 'npm:thing@1.0.0', new: 'npm:thing@2.0.0' })], npm: [neo, ...packages] });

  const read = analysed(root);

  expect(read.errors.join('\n')).toContain('NEO_TOKEN_BOUNDARY_UNSUPPORTED: package-version thing Thing 1.0.0 <> 2.0.0');
});

it('tokens manifest', () => {
  const root = write('app', { 'deno.json': denoJson(), 'c.ts': container("import { Thing } from 'thing';", '{ token: Thing }') });
  const neo = neosyringe();
  const descriptor = 'v1|named|published/thing|Thing|';
  const runtimeKey = `Thing_${HashUtils.hashDescriptor(descriptor)}`;
  const exported = { exportPath: 'index.d.ts', exportName: 'Thing' };
  const manifest = { schemaVersion: 1, packageName: 'thing', contractVersion: '1', tokens: [{ ...exported, runtimeKey, descriptor, typeExport: exported }] };
  const thing = npmPackage('thing', '1.0.0', { 'index.d.ts': 'export declare class Thing {}\n', 'tokens.json': JSON.stringify(manifest) }, [], { neosyringe: { tokensManifest: './tokens.json' } });
  deno.info = () => answered({ modules: [source(`${root}/c.ts`, { [NEO]: NEO_URL, thing: 'npm:thing@1.0.0' })], npm: [neo, thing] });

  const read = analysed(root);

  expect(read.errors).toEqual([]);
  expect(read.ids).toEqual([runtimeKey]);
});

/**
 * A project whose container, in `c.ts`, extends the partial of `partial.ts`: what `partial.ts` imports from JSR is in no
 * import of `c.ts`, so the output has to name those files itself.
 */
function extending(files: { partial: string; container: string; own?: string }, jsr: Readonly<Record<string, string>>, modules: readonly object[]): string {
  const root = write('app', {
    'deno.json': denoJson(),
    'c.ts': `import { defineBuilderConfig, useInterface } from '${NEO}';\nimport { part } from './partial.ts';\n${files.container}\n`,
    'partial.ts': `import { definePartialConfig, useInterface } from '${NEO}';\n${files.partial}\n`,
    ...(files.own === undefined ? {} : { 'own.ts': files.own }),
  });
  const neo = neosyringe();
  deno.info = () => answered({
    modules: [source(`${root}/c.ts`, { [NEO]: NEO_URL, ...jsr }), source(`${root}/partial.ts`, { [NEO]: NEO_URL, ...jsr }), ...modules],
    npm: [neo],
  });
  return root;
}

/** The `import` lines of the output written for the container of `c.ts`. */
function importLines(cwd: string, options: GeneratorOptions): string[] {
  const classic = binding();
  const project = classic.resolveProject({ cwd });
  const view = classic.openView(project);
  try {
    const graphs = new Analyzer(view, { root: project.root, validation: 'strict' }).extractAll();
    const graph = graphs.find((item) => item.sourceFileName?.replace(/\\/g, '/').endsWith('/c.ts'));
    if (graph === undefined) throw new Error('c.ts has no container');
    return new Generator(graph, { ...options }).generate().split('\n').filter((line) => line.startsWith('import '));
  } finally {
    view.close();
  }
}

it('partial jsr import line', () => {
  const specifier = '@std/data-structures/binary_heap.ts';
  const root = extending(
    {
      partial: `import { BinaryHeap } from '${specifier}';\nimport { Own } from './own.ts';\nexport const part = definePartialConfig({ injections: [{ token: BinaryHeap }, { token: Own }] });`,
      container: "export const container = defineBuilderConfig({ name: 'App', extends: [part], injections: [] });",
      own: 'export class Own {}\n',
    },
    { [specifier]: HEAP_URL },
    jsrModules(),
  );

  const lines = importLines(root, { directSymbolNames: true }).map((line) => line.replace(/ as \S+ /, ' as _ '));

  expect(lines).toEqual(expect.arrayContaining([`import * as _ from '${HEAP_URL}';`, "import * as _ from './own';"]));
});

const EFFECT_URL = 'https://jsr.io/@std/data-structures/1.1.3/effect.ts';
const TYPES_URL = 'https://jsr.io/@std/data-structures/1.1.3/types.ts';

it('jsr type and effect imports', () => {
  const cache = write('cache/more', { c3: '(globalThis as { ran?: boolean }).ran = true;\nexport class Marked {}\n', d4: 'export interface Order { total: number }\n' });
  const root = extending(
    {
      partial: [
        "import { Marked } from '@std/data-structures/effect.ts';",
        "import type { Order } from '@std/data-structures/types.ts';",
        'export const part = definePartialConfig({ injections: [',
        '  { token: Marked },',
        '  { token: useInterface<Order>(), useFactory: true, dependencies: [], provider: (): Order => ({ total: 1 }) },',
        '] });',
      ].join('\n'),
      container: [
        "import type { Order } from '@std/data-structures/types.ts';",
        'const order = useInterface<Order>();',
        "export const container = defineBuilderConfig({ name: 'App', optimization: { mode: 'closed', roots: [order] }, extends: [part], injections: [] });",
      ].join('\n'),
    },
    { '@std/data-structures/effect.ts': EFFECT_URL, '@std/data-structures/types.ts': TYPES_URL },
    [esm(EFFECT_URL, `${cache}/c3`, {}), esm(TYPES_URL, `${cache}/d4`, {})],
  );
  const expected = [`import type { Order as __neo_Type_Order } from '${TYPES_URL}';`, `import '${EFFECT_URL}';`];

  const inline = importLines(root, { directSymbolNames: true });
  const separate = importLines(root, { outputDir: `${root}/generated` });

  expect(inline).toEqual(expect.arrayContaining(expected));
  expect(separate).toEqual(expect.arrayContaining(expected));
});

it('unknown container with no node_modules', () => {
  const code = `import type { Container } from '${NEO}';\nexport class Service {}\nexport function use(given: Container): void {\n  given.resolve(Service);\n}\n`;
  const root = write('app', { 'deno.json': denoJson(), 'c.ts': code });
  const neo = neosyringe();
  deno.info = () => answered({ modules: [source(`${root}/c.ts`, { [NEO]: NEO_URL })], npm: [neo] });

  const read = analysed(root);

  expect(read.diagnostics.map(({ code: found, origin, line, character }) => ({ code: found, file: origin.file.replace(/\\/g, '/'), line, character })))
    .toEqual([{ code: 'NEO_UNKNOWN_CONTAINER', file: `${root}/c.ts`, line: 3, character: 2 }]);
  expect(existsSync(`${root}/node_modules`)).toBe(false);
});

it('spawns only what is granted', () => {
  const execPath = '/opt/deno/bin/deno';
  /** Runs on the Deno of `execPath`, whose `run` permission is granted for these commands. The `deno` of the PATH is 2.9.9. */
  const onDeno = (version: string, granted: readonly string[]): void => {
    const querySync = ({ command }: { command: string }) => ({ state: granted.includes(command) ? 'granted' : 'prompt' });
    vi.stubGlobal('Deno', { execPath: () => execPath, version: { deno: version }, permissions: { querySync } });
    deno.spawned.length = 0;
  };
  const ask = () => createDenoInfo(scratch)([`${scratch}/main.ts`]);
  deno.info = () => answered({ modules: [] });

  onDeno('2.9.9', ['deno']);
  ask();
  expect(deno.spawned, 'a path that is not granted is never spawned').toEqual(['deno --version', 'deno info']);

  onDeno('2.9.9', [execPath, 'deno']);
  ask();
  expect(deno.spawned, 'a granted path: only its info').toEqual([`${execPath} info`]);

  onDeno('2.9.10', ['deno']);
  expect(ask).toThrow(`add --allow-run=${execPath}`);
  expect(deno.spawned, 'another deno is not asked').toEqual(['deno --version']);

  onDeno('2.9.9', []);
  expect(ask).toThrow('Add --allow-run=deno');
  expect(deno.spawned, 'no run permission: nothing is spawned').toEqual([]);
});
