import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

// The transformer imports the core from dist. These tests follow src, so a change of the generator is seen without a rebuild.
vi.mock('@djodjonx/neosyringe-core/generator', () => import('../../core/src/generator/index'));
vi.mock('@djodjonx/neosyringe-core/analyzer', () => import('../../core/src/analyzer/index'));
vi.mock('@djodjonx/neosyringe-core/context', () => import('../../core/src/TSContext'));
vi.mock('@djodjonx/neosyringe-core/app', () => import('../../core/src/app/index'));
import * as ts from 'typescript';
import { TSContext } from '@djodjonx/neosyringe-core/context';
import neoSyringeTransformer from '../src/transformer';
import { ESM_OPTIONS, ESM_OUTPUT, ESM_PROJECT } from '../../cli/tests/helpers/esmProject';

// The project type-checks what the transformer writes, and node runs what tsc emits: the text a bundler accepts is not enough.

const REPO = fileURLToPath(new URL('../../..', import.meta.url));
const slashes = (name: string): string => name.replace(/\\/g, '/');

/** TypeScript 6 deprecates `node10` and reports it until the project says so. 5.9 refuses the value that says so. */
const NODE10 = { moduleResolution: 'Node10', ...(Number.parseInt(ts.version, 10) >= 6 ? { ignoreDeprecations: '6.0' } : {}) };

vi.setConfig({ testTimeout: 60_000 });

const dirs: string[] = [];
const previousCwd = process.cwd();
afterEach(() => {
  TSContext.reset();
  process.chdir(previousCwd);
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function link(directory: string, name: string, target: string): void {
  const at = path.join(directory, 'node_modules', name);
  mkdirSync(path.dirname(at), { recursive: true });
  symlinkSync(target, at, 'junction');
}

/** A temporary project that holds `files`, with the runtime package linked from the workspace. */
function project(files: Readonly<Record<string, string>>, options: Readonly<Record<string, unknown>>): string {
  const directory = slashes(realpathSync.native(mkdtempSync(path.join(tmpdir(), 'tsc-typed-'))));
  dirs.push(directory);
  for (const [name, text] of Object.entries({ ...files, 'tsconfig.json': JSON.stringify({ compilerOptions: options, include: ['src'] }) })) {
    mkdirSync(path.dirname(path.join(directory, name)), { recursive: true });
    writeFileSync(path.join(directory, name), text);
  }
  link(directory, '@djodjonx/neosyringe', path.join(REPO, 'packages/neosyringe'));
  process.chdir(directory);
  return directory;
}

interface Compiled {
  /** The errors of the program the transformer answers, as `file: TS2835 text`. */
  errors: string[];
  /** The text the compiler read for a file of the project. */
  text: (name: string) => string;
}

/** `tsc` with the transformer, on the program of the tsconfig of `directory`. The files are emitted. */
function compile(directory: string): Compiled {
  const read = ts.readConfigFile(`${directory}/tsconfig.json`, (name) => ts.sys.readFile(name));
  const parsed = ts.parseJsonConfigFileContent(read.config, ts.sys, directory);
  const host = ts.createCompilerHost(parsed.options);
  const program = neoSyringeTransformer(ts.createProgram(parsed.fileNames, parsed.options, host), host, {}, { ts });
  const emitted = program.emit();
  return {
    errors: [...parsed.errors, ...ts.getPreEmitDiagnostics(program), ...emitted.diagnostics].map((diagnostic) =>
      `${path.basename(diagnostic.file?.fileName ?? '')}: TS${diagnostic.code} ${ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ')}`),
    text: (name) => program.getSourceFile(`${directory}/${name}`)?.text ?? '',
  };
}

function run(directory: string, file = 'dist/main.js'): string {
  const ran = spawnSync(process.execPath, [file], { cwd: directory, encoding: 'utf8' });
  return ran.status === 0 ? ran.stdout : ran.stderr;
}

/** The specifiers of the imports the generator wrote. */
const generatedImports = (text: string): string[] => [...text.matchAll(/^import (?:type )?(?:\* as|\{ \w+ as) __neo_\w+(?: \})? from '([^']+)'/gm)].map((match) => match[1] ?? '');

describe('an ESM project of several files compiled by tsc', () => {
  it('has no type error under every strict flag, and runs with node', () => {
    const directory = project(ESM_PROJECT, ESM_OPTIONS);
    expect(compile(directory).errors).toEqual([]);
    expect(run(directory)).toBe(ESM_OUTPUT);
  });

  it('writes declaration files another project reads', () => {
    const directory = project(ESM_PROJECT, ESM_OPTIONS);
    expect(compile(directory).errors).toEqual([]);
    const consumer = `${directory}/consumer.ts`;
    writeFileSync(consumer, `import { container } from './dist/container.js';
import { Greeter } from './dist/greeter.js';
import { jobs } from './dist/jobs.js';
import { Job } from './dist/job.js';
export const hello: string = container.resolve(Greeter).hello();
export const now: number = jobs.resolve(Job).clock.now();
// @ts-expect-error a declaration that types the service as \`any\` accepts this line
export const wrong: number = container.resolve(Greeter).hello();
`);
    const program = ts.createProgram([consumer], {
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext, strict: true, noEmit: true, types: [],
    });
    expect(ts.getPreEmitDiagnostics(program).map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, ' '))).toEqual([]);
  });

  it('runs through the compiler of ts-patch', () => {
    const plugin = path.join(REPO, 'packages/unplugin');
    if (!existsSync(path.join(plugin, 'dist'))) throw new Error('packages/unplugin/dist is missing: run `pnpm build` before this test.');
    const plugins = [{ transform: '@djodjonx/neosyringe-plugin/transformer', transformProgram: true }];
    const directory = project(ESM_PROJECT, { ...ESM_OPTIONS, plugins });
    link(directory, '@djodjonx/neosyringe-plugin', plugin);
    link(directory, 'typescript', path.join(plugin, 'node_modules/typescript'));
    const tspc = spawnSync(process.execPath, [path.join(plugin, 'node_modules/ts-patch/bin/tspc.js'), '-p', 'tsconfig.json'], { cwd: directory, encoding: 'utf8' });
    expect(tspc.stdout + tspc.stderr).toBe('');
    expect(run(directory)).toBe(ESM_OUTPUT);
  });
});

describe('the extension of a generated import', () => {
  /** A class and a factory of a partial, in the folder `parts`: the container imports its files. */
  const SMALL = (extension: string): Record<string, string> => ({
    'src/parts/clock.ts': 'export class Clock { now(): number { return 7; } }\n',
    'src/parts/part.ts': `import { definePartialConfig } from '@djodjonx/neosyringe';
import { Clock } from './clock${extension}';
export const part = definePartialConfig({ injections: [{ token: Clock }] });
`,
    'src/container.ts': `import { defineBuilderConfig } from '@djodjonx/neosyringe';
import { part } from './parts/part${extension}';
export const container = defineBuilderConfig({ name: 'C', extends: [part], injections: [] });
`,
    'src/main.ts': `import { container } from './container${extension}';
import { Clock } from './parts/clock${extension}';
console.log(container.resolve(Clock).now());
`,
  });
  const BASE = { target: 'ES2022', rootDir: 'src', outDir: 'dist', strict: true, types: [] };
  const NODE = { ...BASE, module: 'NodeNext', moduleResolution: 'NodeNext' };
  const ESM = { 'package.json': JSON.stringify({ type: 'module' }) };
  const CJS = { 'package.json': JSON.stringify({ type: 'commonjs' }) };

  const built = (files: Record<string, string>, options: Record<string, unknown>): { errors: string[]; imports: string[]; printed: string } => {
    const directory = project(files, options);
    const { errors, text } = compile(directory);
    return { errors, imports: generatedImports(text('src/container.ts')), printed: run(directory) };
  };

  it('is .js in an ES module of node16 and nodenext', () => {
    for (const module of ['Node16', 'NodeNext']) {
      expect(built({ ...ESM, ...SMALL('.js') }, { ...NODE, module, moduleResolution: module })).toEqual({ errors: [], imports: ['./parts/clock.js'], printed: '7\n' });
    }
  });

  it('is .js when the project writes .js under the bundler resolution, so node runs the output', () => {
    expect(built({ ...ESM, ...SMALL('.js') }, { ...BASE, module: 'ESNext', moduleResolution: 'Bundler' })).toEqual({ errors: [], imports: ['./parts/clock.js'], printed: '7\n' });
  });

  it('stays out when the project writes none', () => {
    expect(built({ ...CJS, ...SMALL('') }, { ...BASE, module: 'CommonJS', ...NODE10 })).toEqual({ errors: [], imports: ['./parts/clock'], printed: '7\n' });
    expect(built({ ...CJS, ...SMALL('') }, NODE)).toEqual({ errors: [], imports: ['./parts/clock'], printed: '7\n' });
    expect(built({ ...ESM, ...SMALL('') }, { ...BASE, module: 'Preserve', moduleResolution: 'Bundler' })).toMatchObject({ errors: [], imports: ['./parts/clock'] });
  });

  it('is the one node needs when the container has no relative import of its own', () => {
    const files: Record<string, string> = {
      ...SMALL('.js'),
      'package.json': JSON.stringify({ type: 'module', imports: { '#part': './dist/parts/part.js' } }),
    };
    const container = files['src/container.ts'].replace('./parts/part.js', '#part');
    expect(built({ ...files, 'src/container.ts': container }, NODE)).toEqual({ errors: [], imports: ['./parts/clock.js'], printed: '7\n' });
  });

  it('follows .mts, .cts and a .tsx kept as .jsx', () => {
    const renamed = (from: string, to: string): Record<string, string> => Object.fromEntries(Object.entries(SMALL('.js'))
      .map(([name, text]) => [name === 'src/parts/clock.ts' ? `src/parts/clock${from}` : name, text.replaceAll('clock.js', `clock${to}`)]));
    expect(built({ ...ESM, ...renamed('.mts', '.mjs') }, NODE)).toEqual({ errors: [], imports: ['./parts/clock.mjs'], printed: '7\n' });
    expect(built({ ...CJS, ...renamed('.cts', '.cjs') }, NODE)).toEqual({ errors: [], imports: ['./parts/clock.cjs'], printed: '7\n' });
    expect(built({ ...ESM, ...renamed('.tsx', '.jsx') }, { ...NODE, jsx: 'Preserve' })).toMatchObject({ errors: [], imports: ['./parts/clock.jsx'] });
    expect(built({ ...ESM, ...renamed('.tsx', '.js') }, { ...NODE, jsx: 'React' })).toEqual({ errors: [], imports: ['./parts/clock.js'], printed: '7\n' });
  });
});

describe('a useValue of a partial of another file', () => {
  it('has the type of its registration in a CommonJS project', () => {
    const directory = project({
      'package.json': JSON.stringify({ type: 'commonjs' }),
        'src/types.ts': 'export interface Config { readonly url: string }\nexport class Client { constructor(readonly config: Config) {} }\n',
      'src/part.ts': `import { definePartialConfig, useInterface } from '@djodjonx/neosyringe';
import type { Config } from './types';
export const part = definePartialConfig({ injections: [{ token: useInterface<Config>(), useValue: { url: '/api' } }] });
`,
      'src/main.ts': `import { defineBuilderConfig } from '@djodjonx/neosyringe';
import { part } from './part';
import { Client } from './types';
export const container = defineBuilderConfig({ name: 'C', extends: [part], injections: [{ token: Client }] });
console.log(container.resolve(Client).config.url);
`,
    }, { target: 'ES2022', module: 'CommonJS', ...NODE10, rootDir: 'src', outDir: 'dist', strict: true, noUncheckedIndexedAccess: true, types: [] });
    expect(compile(directory).errors).toEqual([]);
    expect(readFileSync(path.join(directory, 'dist/main.js'), 'utf8')).toContain('part_1.part.injections[0].useValue');
    expect(run(directory)).toBe('/api\n');
  });
});
