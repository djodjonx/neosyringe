import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

// The transformer imports the core from dist. These tests follow src, so a change of the core is seen without a rebuild.
vi.mock('@djodjonx/neosyringe-core/generator', () => import('../../core/src/generator/index'));
vi.mock('@djodjonx/neosyringe-core/analyzer', () => import('../../core/src/analyzer/index'));
vi.mock('@djodjonx/neosyringe-core/context', () => import('../../core/src/TSContext'));
vi.mock('@djodjonx/neosyringe-core/app', () => import('../../core/src/app/index'));
import * as ts from 'typescript';
import { TSContext } from '@djodjonx/neosyringe-core/context';
import neoSyringeTransformer from '../src/transformer';

// #579: the diagnostics of the source program cost a type check of the file. They are asked where a scope call can be wrong only.

const REPO = fileURLToPath(new URL('../../..', import.meta.url));

const dirs: string[] = [];
const previousCwd = process.cwd();
afterEach(() => {
  TSContext.reset();
  process.chdir(previousCwd);
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const container = (inputs: string): string => `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
export interface Req { id: string }
export class Handler {}
export const requests = defineBuilderConfig({ name: 'Requests', ${inputs}injections: [{ token: Handler }] });
`;

/** A call of each name on a template or a bound scope, and calls of the same names that are on neither. */
const FILES = {
  'create.ts': `import { useInterface } from '@djodjonx/neosyringe';
import { requests, type Req } from './container';
export const scope = () => requests.createScope({ values: [{ token: useInterface<Req>(), useValue: { id: 'a' } }] });
`,
  'bound.ts': `import { scope } from './create';
export const child = () => scope().createScope;
export const used = (bound: ReturnType<typeof scope>) => bound.createScope({ values: [] });
`,
  'resolved.ts': `import { requests, Handler } from './container';
export const wrong = (template: typeof requests) => template.resolve(Handler);
`,
  'plain.ts': `export const own = { resolve: (name: string) => name, createScope: () => 1, initialize: () => 2 };
export const used = [own.resolve('a'), own.createScope(), own.initialize()];
`,
  'bound-resolve.ts': `import { scope } from './create';
import { Handler } from './container';
export const handler = () => scope().resolve(Handler);
`,
  'quiet.ts': 'export const quiet = 1;\n',
};

/** A temporary project of the container and the files, with the runtime package linked from the workspace. */
function project(files: Readonly<Record<string, string>>): { directory: string; names: string[] } {
  const directory = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'scope-values-asked-'))).replace(/\\/g, '/');
  dirs.push(directory);
  mkdirSync(path.join(directory, 'src'));
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(directory, 'src', name), text);
  mkdirSync(path.join(directory, 'node_modules/@djodjonx'), { recursive: true });
  symlinkSync(path.join(REPO, 'packages/neosyringe'), path.join(directory, 'node_modules/@djodjonx/neosyringe'), 'junction');
  process.chdir(directory);
  return { directory, names: Object.keys(files).map((name) => `${directory}/src/${name}`) };
}

/** The files of the source program whose semantic diagnostics the transformer asked. */
function asked(files: Readonly<Record<string, string>>): string[] {
  const { names } = project(files);
  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, strict: true, types: [], skipLibCheck: true,
  };
  const host = ts.createCompilerHost(options);
  const program = ts.createProgram(names, options, host);
  const spy = vi.spyOn(program, 'getSemanticDiagnostics');
  neoSyringeTransformer(program, host, {}, { ts });
  return spy.mock.calls.map(([file]) => (file === undefined ? 'every file' : path.basename(file.fileName))).toSorted();
}

describe('the source diagnostics the transformer asks', () => {
  it('source diagnostics are asked for scope call files only', { timeout: 60_000 }, () => {
    expect(asked({ 'container.ts': container('scopeInputs: [useInterface<Req>()], '), ...FILES }))
      .toEqual(['bound.ts', 'create.ts', 'resolved.ts']);
    TSContext.reset();
    expect(asked({
      'container.ts': container(''),
      'create.ts': "import { requests } from './container';\nexport const scope = () => requests.createScope();\n",
    })).toEqual([]);
  });
});
