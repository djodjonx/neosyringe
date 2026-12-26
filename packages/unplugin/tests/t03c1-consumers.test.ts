import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('@djodjonx/neosyringe-core/generator', () => import('../../core/src/generator/index'));
vi.mock('@djodjonx/neosyringe-core/analyzer', () => import('../../core/src/analyzer/index'));
vi.mock('@djodjonx/neosyringe-core/app', () => import('../../core/src/app/index'));
vi.mock('@djodjonx/neosyringe-core/context', () => import('../../core/src/TSContext'));

import * as ts from 'typescript';
import type { ProgramTransformerExtras } from 'ts-patch';
import { Analyzer, type AnalysisError } from '@djodjonx/neosyringe-core/analyzer';
import { normalizeDiagnostic, type NormalizedDiagnostic } from '@djodjonx/neosyringe-core/testing';
import { TSContext } from '@djodjonx/neosyringe-core/context';
import init from '../../lsp/src/index';
import { buildJsonReport } from '../../cli/src/report';
import { neoSyringePlugin } from '../src/index';
import neoSyringeTransformer from '../src/transformer';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

const CONTAINER = `
  import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';

  export interface IPort { id: number }
  export class WrongImpl { name = 'x' }
  export class Dep {}
  export class NeedsMissing { constructor(public dep: Dep) {} }
  export class Dup {}
  export class CycleA { constructor(public b: CycleB) {} }
  export class CycleB { constructor(public a: CycleA) {} }
  export class Conn { dispose(): void {} }
  export class Holder { constructor(public conn: Conn) {} }

  export const container = defineBuilderConfig({
    name: 'P6Container',
    injections: [
      { token: NeedsMissing },
      { token: Dup },
      { token: Dup },
      { token: useInterface<IPort>(), provider: WrongImpl },
      { token: CycleA },
      { token: CycleB },
      { token: Conn, lifecycle: 'transient' },
      { token: Holder },
    ],
  });
`;

// No container here: only a resolve call that the container does not satisfy.
const CALLER = `
  import { container, Dep } from './container';
  export const missing = container.resolve(Dep);
`;

// A third-party package that depends on NeoSyringe and ships no tokens manifest: its token is an
// undeclared boundary (packages/core/src/analyzer/shared/tokensManifest.ts:66).
const BOUNDARY_CONTAINER = `
  import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
  import type { Clock } from './node_modules/acme-logger/dist/index';

  export class NeedsClock { constructor(public clock: Clock) {} }

  export const container = defineBuilderConfig({
    name: 'BoundaryContainer',
    injections: [
      { token: useInterface<Clock>(), useValue: { now: () => 0 } },
      { token: NeedsClock },
    ],
  });
`;

const BOUNDARY_CALLER = 'export const untouched = 1;\n';

// A closed parent exports Shown only. The child reads Secret, which the parent keeps private.
const CLOSED_CONTAINER = `
  import { defineBuilderConfig } from '@djodjonx/neosyringe';

  export class Secret {}
  export class Shown {}
  export class NeedsSecret { constructor(public secret: Secret) {} }

  export const parent = defineBuilderConfig({
    name: 'ClosedParent',
    optimization: { mode: 'closed', roots: [Shown] },
    injections: [{ token: Shown }, { token: Secret }],
  });

  export const child = defineBuilderConfig({
    name: 'ClosedChild',
    useContainer: parent,
    injections: [{ token: NeedsSecret }],
  });
`;

const CLOSED_CALLER = 'export const untouched = 1;\n';

// The graph reports the duplicate; only the snapshot checks the return type of a factory.
const MIXED_CONTAINER = `
  import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';

  export interface IPort { id: number }
  export class Dup {}

  export const container = defineBuilderConfig({
    name: 'MixedContainer',
    injections: [
      { token: Dup },
      { token: Dup },
      { token: useInterface<IPort>(), useFactory: true, dependencies: [], provider: () => ({ name: 'x' }) },
    ],
  });
`;

const MIXED_CALLER = 'export const untouched = 1;\n';

// A needs every M, and each M needs A: the cycle goes through a multi token.
const MULTI_CYCLE_CONTAINER = `
  import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';

  export interface CycleA { seen: number }
  export interface CycleM { n: number }
  const cycleA = useInterface<CycleA>();
  const cycleM = useInterface<CycleM>();

  export const container = defineBuilderConfig({
    name: 'MultiCycle',
    injections: [
      { token: cycleA, useFactory: true, dependencies: [{ all: cycleM }], provider: (ctx) => ({ seen: ctx.resolveAll(cycleM).length }) },
      { token: cycleM, useFactory: true, multi: true, dependencies: [cycleA], provider: () => ({ n: 1 }) },
      { token: cycleM, useFactory: true, multi: true, dependencies: [cycleA], provider: () => ({ n: 2 }) },
    ],
  });
`;

const MULTI_CYCLE_CALLER = 'export const untouched = 1;\n';

// A class takes a token that only has multi contributions: it would receive `undefined`.
const MULTI_ONLY_CONTAINER = `
  import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';

  export interface IPlugin { name: string }
  export class P1 implements IPlugin { name = 'p1'; }
  export class P2 implements IPlugin { name = 'p2'; }
  export class One { constructor(public p: IPlugin) {} }

  export const container = defineBuilderConfig({
    name: 'MultiOnly',
    injections: [
      { token: useInterface<IPlugin>(), provider: P1, multi: true },
      { token: useInterface<IPlugin>(), provider: P2, multi: true },
      { token: One },
    ],
  });
`;

const MULTI_ONLY_CALLER = 'export const untouched = 1;\n';

// The consumer lives in a partial that expects the token; the builder gives it as a multi token only.
const MULTI_PARTIAL_CONTAINER = `
  import { defineBuilderConfig, definePartialConfig, useInterface } from '@djodjonx/neosyringe';

  export interface IPlugin { name: string }
  export class P1 implements IPlugin { name = 'p1'; }
  export class One { constructor(public p: IPlugin) {} }

  const partial = definePartialConfig({
    expects: [useInterface<IPlugin>()],
    injections: [{ token: One }],
  });

  export const container = defineBuilderConfig({
    name: 'MultiPartial',
    extends: [partial],
    injections: [{ token: useInterface<IPlugin>(), provider: P1, multi: true }],
  });
`;

// The parent and the child both register the token with multi: true: the parent provides it too.
const MULTI_PARENT_CONTAINER = `
  import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';

  export interface IPlugin { name: string }
  export class P1 implements IPlugin { name = 'p1'; }
  export class P2 implements IPlugin { name = 'p2'; }
  export class One { constructor(public p: IPlugin) {} }

  export const parent = defineBuilderConfig({
    name: 'MultiParent',
    injections: [{ token: useInterface<IPlugin>(), provider: P1, multi: true }],
  });

  export const child = defineBuilderConfig({
    name: 'MultiChild',
    useContainer: parent,
    injections: [
      { token: useInterface<IPlugin>(), provider: P2, multi: true },
      { token: One },
    ],
  });
`;

let dir = '';
let previousCwd = '';
let containerText = CONTAINER;
let callerText = CALLER;

/** Writes the two files of the fixture the next consumers will read. */
function useFixture(container: string, caller: string): void {
  containerText = container;
  callerText = caller;
  writeFileSync(path.join(dir, 'container.ts'), container);
  writeFileSync(path.join(dir, 'caller.ts'), caller);
}

beforeAll(() => {
  previousCwd = process.cwd();
  dir = realpathSync(mkdtempSync(path.join(tmpdir(), 't03c1-p6-')));
  writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify({
    compilerOptions: {
      target: 'ES2020',
      module: 'ESNext',
      moduleResolution: 'bundler',
      strict: true,
      skipLibCheck: true,
      lib: ['ES2020'],
      types: [],
      baseUrl: REPO,
      paths: { '@djodjonx/neosyringe': ['packages/neosyringe/src/index.ts'] },
    },
  }));
  const packageDist = path.join(dir, 'node_modules', 'acme-logger', 'dist');
  mkdirSync(packageDist, { recursive: true });
  writeFileSync(
    path.join(dir, 'node_modules', 'acme-logger', 'package.json'),
    JSON.stringify({ name: 'acme-logger', version: '1.0.0', dependencies: { '@djodjonx/neosyringe': '0.0.0' } }),
  );
  writeFileSync(path.join(packageDist, 'index.d.ts'), 'export interface Clock { now(): number }\n');
  useFixture(CONTAINER, CALLER);
  process.chdir(dir);
});

afterAll(() => {
  TSContext.reset();
  process.chdir(previousCwd);
  rmSync(dir, { recursive: true, force: true });
});

function programOf(): ts.Program {
  const config = ts.readConfigFile(path.join(dir, 'tsconfig.json'), ts.sys.readFile);
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, dir, undefined, path.join(dir, 'tsconfig.json'));
  // Only the files that never change are parsed once: the TypeScript lib and the runtime package. A fixture file is
  // rewritten by `useFixture` and never cached, whatever the spelling of its path (Windows: backslashes, 8.3 names).
  const host = ts.createCompilerHost(parsed.options);
  const parse = host.getSourceFile;
  host.getSourceFile = (name, languageVersion, ...rest) => {
    if (!isShared(name)) return parse.call(host, name, languageVersion, ...rest);
    const key = `${name}|${String(languageVersion)}`;
    const known = sharedFiles.get(key);
    if (known) return known;
    const parsedFile = parse.call(host, name, languageVersion, ...rest);
    if (parsedFile) sharedFiles.set(key, parsedFile);
    return parsedFile;
  };
  return ts.createProgram([path.join(dir, 'container.ts'), path.join(dir, 'caller.ts')], parsed.options, host);
}

function normalizedPath(file: string): string {
  return path.resolve(file).replace(/\\/g, '/').toLowerCase();
}

/** A file of the TypeScript lib or of the runtime package source: the only files `programOf` reuses between programs. */
function isShared(file: string): boolean {
  const name = normalizedPath(file);
  const roots = [path.dirname(ts.getDefaultLibFilePath({})), path.join(REPO, 'packages/neosyringe')].map(normalizedPath);
  return roots.some((root) => name.startsWith(`${root}/`));
}

const sharedFiles = new Map<string, ts.SourceFile>();

function sorted(items: readonly NormalizedDiagnostic[]): NormalizedDiagnostic[] {
  return [...items].sort((left, right) =>
    left.file.localeCompare(right.file) || left.start - right.start || left.code.localeCompare(right.code));
}

function fromAnalysisErrors(errors: readonly AnalysisError[]): NormalizedDiagnostic[] {
  return sorted(errors.map(normalizeDiagnostic));
}

/** CLI: what main() calls — the analyzer's extractAllErrors, written by buildJsonReport. */
function viaCli(program: ts.Program): NormalizedDiagnostic[] {
  const errors = new Analyzer(program, { root: process.cwd(), validation: 'strict' }).extractAllErrors();
  const report = buildJsonReport(errors, dir);
  return sorted(report.errors.map((item) => {
    const file = path.join(dir, item.file).replace(/\\/g, '/');
    const text = readFileSync(file, 'utf8');
    const lines = text.split('\n');
    let start = 0;
    for (let index = 0; index < item.line - 1; index += 1) start += (lines[index] ?? '').length + 1;
    return {
      code: item.code ?? item.type,
      severity: item.severity,
      file,
      start: start + item.column - 1,
    };
  }));
}

const TYPE_OF_LSP_CODE: Record<number, string> = {
  9994: 'unsupported',
  9995: 'missing',
  9996: 'cycle',
  9997: 'type-mismatch',
  9998: 'duplicate',
};

interface FakeLspInfo {
  languageService: Pick<ts.LanguageService, 'getSemanticDiagnostics' | 'getProgram'>;
  project: {
    getCurrentDirectory(): string;
    projectService: { logger: { info(): void; loggingEnabled(): boolean; startGroup(): void; endGroup(): void } };
  };
}

/** The part of PluginCreateInfo the plugin reads, checked at run time before it is used as the whole. */
function isCreateInfo(value: FakeLspInfo): value is FakeLspInfo & ts.server.PluginCreateInfo {
  return typeof value.languageService.getProgram === 'function'
    && typeof value.languageService.getSemanticDiagnostics === 'function'
    && typeof value.project.getCurrentDirectory === 'function';
}

function fakeCreateInfo(program: ts.Program): ts.server.PluginCreateInfo {
  const info: FakeLspInfo = {
    languageService: { getSemanticDiagnostics: () => [], getProgram: () => program },
    project: {
      getCurrentDirectory: () => dir,
      projectService: { logger: { info: () => {}, loggingEnabled: () => false, startGroup: () => {}, endGroup: () => {} } },
    },
  };
  if (!isCreateInfo(info)) throw new Error('the fake plugin info is incomplete');
  return info;
}

/** LSP: the plugin's getSemanticDiagnostics, file by file. */
function viaLsp(program: ts.Program): NormalizedDiagnostic[] {
  const proxy = init({ typescript: ts }).create(fakeCreateInfo(program));
  const found: NormalizedDiagnostic[] = [];
  for (const file of [path.join(dir, 'container.ts'), path.join(dir, 'caller.ts')]) {
    for (const diagnostic of proxy.getSemanticDiagnostics(file)) {
      const text = typeof diagnostic.messageText === 'string' ? diagnostic.messageText : '';
      if (!text.includes('[NeoSyringe]')) continue;
      const named = /\[NeoSyringe\] (NEO_[A-Z_]+)/.exec(text);
      found.push({
        code: named?.[1] ?? TYPE_OF_LSP_CODE[diagnostic.code] ?? String(diagnostic.code),
        severity: diagnostic.category === ts.DiagnosticCategory.Warning ? 'warning' : 'error',
        file: diagnostic.file?.fileName ?? '',
        start: diagnostic.start ?? -1,
      });
    }
  }
  return sorted(found);
}

function analysisErrorsOf(error: unknown): AnalysisError[] {
  if (!(error instanceof Error)) throw new Error('an Error was expected');
  const carried = (error as Error & { analysisErrors?: AnalysisError[] }).analysisErrors;
  if (!carried) throw new Error(`the error carries no analysis errors: ${error.message}`);
  return carried;
}

function thrown(run: () => unknown): unknown {
  try {
    run();
  } catch (error: unknown) {
    return error;
  }
  throw new Error('a throw was expected');
}

/** The analysis errors of a failure, none when the step did not fail. */
function failedWith(run: () => unknown): AnalysisError[] {
  try {
    run();
  } catch (error: unknown) {
    return analysisErrorsOf(error);
  }
  return [];
}

/** Bundler plugin: transform of each file, then buildEnd. The failures carry the analysis errors. */
function viaPlugin(): NormalizedDiagnostic[] {
  const plugin = neoSyringePlugin.vite({ project: 'tsconfig.json' });
  if (Array.isArray(plugin) || typeof plugin.transform !== 'function' || typeof plugin.buildEnd !== 'function') {
    throw new Error('hooks transform et buildEnd attendus');
  }
  const transform = plugin.transform as (code: string, id: string) => unknown;
  const buildEnd = plugin.buildEnd as () => void;
  const errors: AnalysisError[] = [];
  const containerFile = path.join(dir, 'container.ts').replace(/\\/g, '/');
  errors.push(...failedWith(() => transform(containerText, containerFile)));
  errors.push(...failedWith(() => transform(callerText, path.join(dir, 'caller.ts'))));
  errors.push(...failedWith(() => buildEnd()));
  return fromAnalysisErrors(errors);
}

const transformerExtras: ProgramTransformerExtras = { ts };

/** ts-patch transformer: one program. Analysis and usage errors are diagnostics on the returned program. */
function viaTransformer(program: ts.Program): NormalizedDiagnostic[] {
  const returned = neoSyringeTransformer(program, undefined, {}, transformerExtras);
  const found: NormalizedDiagnostic[] = [];
  for (const diagnostic of returned.getGlobalDiagnostics()) {
    const text = typeof diagnostic.messageText === 'string' ? diagnostic.messageText : '';
    if (!text.includes('[NeoSyringe]')) continue;
    const named = /\[NeoSyringe\] (NEO_[A-Z_]+)/.exec(text);
    found.push({
      code: named?.[1] ?? TYPE_OF_LSP_CODE[diagnostic.code] ?? String(diagnostic.code),
      severity: diagnostic.category === ts.DiagnosticCategory.Warning ? 'warning' : 'error',
      file: diagnostic.file?.fileName ?? '',
      start: diagnostic.start ?? -1,
    });
  }
  return sorted(found);
}

// The text each consumer shows. The core message is the same everywhere; only the presentation around it differs:
// the CLI report holds it as is, the LSP and the transformer write `[NeoSyringe] <code>: ` in front, and the plugin
// throws the block of each error (position and code, message, chain, fix).
const LSP_PREFIX = /^\[NeoSyringe\] NEO_[A-Z_]+: /;

function withoutPrefix(text: string, prefix: RegExp): string {
  if (!prefix.test(text)) throw new Error(`the message has not the expected presentation prefix: ${text}`);
  return text.replace(prefix, '');
}

function messagesViaCli(program: ts.Program): string[] {
  return buildJsonReport(new Analyzer(program, { root: process.cwd(), validation: 'strict' }).extractAllErrors(), dir).errors.map((item) => item.message);
}

function messagesViaLsp(program: ts.Program): string[] {
  const proxy = init({ typescript: ts }).create(fakeCreateInfo(program));
  const shown: string[] = [];
  for (const file of [path.join(dir, 'container.ts'), path.join(dir, 'caller.ts')]) {
    for (const diagnostic of proxy.getSemanticDiagnostics(file)) {
      const text = typeof diagnostic.messageText === 'string' ? diagnostic.messageText : '';
      if (text.includes('[NeoSyringe]')) shown.push(withoutPrefix(text, LSP_PREFIX));
    }
  }
  return shown;
}

/** The message of each error block of the failure of `run`: the second line of the block. None when the step did not fail. */
function linesOfFailure(run: () => unknown): string[] {
  try {
    run();
  } catch (error: unknown) {
    if (!(error instanceof Error)) throw new Error('an Error was expected');
    return error.message
      .split('\n\n')
      .filter((block) => /^\S+:\d+:\d+ error \S+\n/.test(block))
      .map((block) => block.split('\n')[1] ?? '');
  }
  return [];
}

function messagesViaPlugin(): string[] {
  const plugin = neoSyringePlugin.vite({ project: 'tsconfig.json' });
  if (Array.isArray(plugin) || typeof plugin.transform !== 'function' || typeof plugin.buildEnd !== 'function') {
    throw new Error('hooks transform et buildEnd attendus');
  }
  const transform = plugin.transform as (code: string, id: string) => unknown;
  const buildEnd = plugin.buildEnd as () => void;
  return [
    ...linesOfFailure(() => transform(containerText, path.join(dir, 'container.ts'))),
    ...linesOfFailure(() => transform(callerText, path.join(dir, 'caller.ts'))),
    ...linesOfFailure(() => buildEnd()),
  ];
}

function messagesViaTransformer(program: ts.Program): string[] {
  const returned = neoSyringeTransformer(program, undefined, {}, transformerExtras);
  const shown: string[] = [];
  for (const diagnostic of returned.getGlobalDiagnostics()) {
    const text = typeof diagnostic.messageText === 'string' ? diagnostic.messageText : '';
    if (!text.includes('[NeoSyringe]')) continue;
    shown.push(withoutPrefix(text, LSP_PREFIX));
  }
  return shown;
}

describe('T03 C1 every consumer reports the same normalized diagnostics', () => {
  it('P6 CLI, LSP, plugin (transform + buildEnd) and transformer agree on one fixture', () => {
    useFixture(CONTAINER, CALLER);
    const cli = viaCli(programOf());
    const codes = cli.map((item) => item.code);
    expect(codes).toEqual(expect.arrayContaining([
      'NEO_MISSING_PROVIDER',
      'NEO_DUPLICATE_PROVIDER',
      'type-mismatch',
      'NEO_CYCLE',
      'NEO_DISPOSABLE_TRANSIENT_CAPTURED',
    ]));
    // The resolve call of a file with no container is part of the set.
    expect(cli.some((item) => item.file.endsWith('caller.ts') && item.code === 'NEO_MISSING_PROVIDER')).toBe(true);

    expect(viaLsp(programOf())).toEqual(cli);
    // The container transform of the plugin throws, so its buildEnd skips the usage check: the plugin drops the
    // usage error of caller.ts (a resolve call outside every container) and keeps the rest of the set.
    const withoutCallerUsage = cli.filter((item) => !(item.file.endsWith('caller.ts') && item.code === 'NEO_MISSING_PROVIDER'));
    expect(withoutCallerUsage).toHaveLength(cli.length - 1);
    expect(viaPlugin()).toEqual(withoutCallerUsage);
    expect(viaTransformer(programOf())).toEqual(cli);
  });

  it('W8 the build prints the block of the snapshot for a missing dependency and still carries the snapshot errors', () => {
    useFixture(CONTAINER, CALLER);
    const plugin = neoSyringePlugin.vite({ project: 'tsconfig.json' });
    if (Array.isArray(plugin) || typeof plugin.transform !== 'function') throw new Error('hook transform attendu');
    const transform = plugin.transform as (code: string, id: string) => unknown;
    const failure = thrown(() => transform(CONTAINER, path.join(dir, 'container.ts')));
    if (!(failure instanceof Error)) throw new Error('an Error was expected');
    // The block of the CLI: position, code, the message of the snapshot, the chain and the fix.
    expect(failure.message).toContain([
      'container.ts:17:9 error NEO_MISSING_PROVIDER',
      "Missing injection: 'Dep' required by 'NeedsMissing' is not registered in this builder nor its parents/extends",
      'Dependency chain: NeedsMissing -> Dep',
      "Fix: Register 'Dep' in the same container as 'NeedsMissing', in a parent container (useContainer) or in an extended partial.",
    ].join('\n'));
    const carried = analysisErrorsOf(failure).map(normalizeDiagnostic);
    expect(carried.some((item) => item.code === 'NEO_MISSING_PROVIDER')).toBe(true);
  });

  it('W9 an undeclared token boundary is the same diagnostics for the CLI, the IDE, the build and the transformer, and extractAll does not throw', () => {
    useFixture(BOUNDARY_CONTAINER, BOUNDARY_CALLER);
    const cli = viaCli(programOf());
    const boundary = cli.filter((item) => item.code === 'NEO_TOKEN_BOUNDARY_UNSUPPORTED');
    const at = (start: number) => ({
      code: 'NEO_TOKEN_BOUNDARY_UNSUPPORTED',
      severity: 'error',
      file: path.join(dir, 'container.ts').replace(/\\/g, '/'),
      start,
    });
    // One per injection that reaches the boundary: the value of Clock, and the constructor of NeedsClock.
    expect(boundary).toEqual([
      at(BOUNDARY_CONTAINER.indexOf('{ token: useInterface<Clock>()')),
      at(BOUNDARY_CONTAINER.indexOf('{ token: NeedsClock }')),
    ]);
    expect(viaLsp(programOf())).toEqual(cli);
    expect(viaPlugin()).toEqual(cli);
    expect(viaTransformer(programOf())).toEqual(cli);

    // Base: extractAll threw a NeoTokenError here. The snapshot keeps the error on the graph instead.
    const graphs = new Analyzer(programOf(), { root: process.cwd(), validation: 'strict' }).extractAll();
    expect(graphs.flatMap((graph) => graph.errors ?? []).map((error) => error.code)).toContain('NEO_TOKEN_BOUNDARY_UNSUPPORTED');
  });

  it('W10 a private token of a closed parent read by the child is the same diagnostic for the CLI, the IDE, the build and the transformer', () => {
    useFixture(CLOSED_CONTAINER, CLOSED_CALLER);
    const cli = viaCli(programOf());
    // The child reads Secret, which the closed parent keeps private (the build path refused it already).
    expect(cli).toEqual([{
      code: 'NEO_MISSING_PROVIDER',
      severity: 'error',
      file: path.join(dir, 'container.ts').replace(/\\/g, '/'),
      start: CLOSED_CONTAINER.indexOf('token: NeedsSecret'),
    }]);
    expect(viaLsp(programOf())).toEqual(cli);
    expect(viaPlugin()).toEqual(cli);
    expect(viaTransformer(programOf())).toEqual(cli);
  });

  it('W12 a cycle through a multi token is the same diagnostics for the CLI, the IDE, the build and the transformer', () => {
    useFixture(MULTI_CYCLE_CONTAINER, MULTI_CYCLE_CALLER);
    const first = MULTI_CYCLE_CONTAINER.indexOf('{ token: cycleM');
    const second = MULTI_CYCLE_CONTAINER.indexOf('{ token: cycleM', first + 1);
    expect(second).toBeGreaterThan(first);
    const at = (start: number) => ({
      code: 'NEO_CYCLE',
      severity: 'error',
      file: path.join(dir, 'container.ts').replace(/\\/g, '/'),
      start,
    });
    // One error on each contribution of M that closes the cycle, none on A.
    const expected = [at(first), at(second)];
    const cli = viaCli(programOf());
    expect(cli).toEqual(expected);
    expect(viaLsp(programOf())).toEqual(expected);
    expect(viaPlugin()).toEqual(expected);
    expect(viaTransformer(programOf())).toEqual(expected);
    // The message each consumer shows is the message of the core, behind its own presentation prefix.
    const core = [
      'Circular dependency detected: CycleA -> CycleM -> CycleA',
      'Circular dependency detected: CycleA -> CycleM -> CycleA',
    ];
    expect(new Analyzer(programOf(), { root: process.cwd(), validation: 'strict' }).extractAllErrors().map((error) => error.message)).toEqual(core);
    expect(messagesViaCli(programOf()), 'CLI report').toEqual(core);
    expect(messagesViaLsp(programOf()), 'LSP diagnostic').toEqual(core);
    expect(messagesViaPlugin(), 'plugin error').toEqual(core);
    expect(messagesViaTransformer(programOf()), 'transformer error').toEqual(core);
  });

  it('P7 a multi-only constructor token has one code and position on four surfaces and stops the transform', () => {
    useFixture(MULTI_ONLY_CONTAINER, MULTI_ONLY_CALLER);
    const expected = [{
      code: 'NEO_MULTI_REQUIRES_RESOLVE_ALL',
      severity: 'error',
      file: path.join(dir, 'container.ts').replace(/\\/g, '/'),
      start: MULTI_ONLY_CONTAINER.indexOf('token: One'),
    }];
    expect(viaCli(programOf())).toEqual(expected);
    expect(viaLsp(programOf())).toEqual(expected);
    expect(viaPlugin()).toEqual(expected);
    expect(viaTransformer(programOf())).toEqual(expected);

    // The transform of the container file throws with the code: it is not left to buildEnd.
    const plugin = neoSyringePlugin.vite({ project: 'tsconfig.json' });
    if (Array.isArray(plugin) || typeof plugin.transform !== 'function') throw new Error('hook transform attendu');
    const transform = plugin.transform as (code: string, id: string) => unknown;
    const failure = thrown(() => transform(MULTI_ONLY_CONTAINER, path.join(dir, 'container.ts')));
    expect(analysisErrorsOf(failure).map((error) => error.code)).toEqual(['NEO_MULTI_REQUIRES_RESOLVE_ALL']);

    // One message on the four surfaces: the core's, naming the class, the parameter and the token.
    const core = new Analyzer(programOf(), { root: process.cwd(), validation: 'strict' }).extractAllErrors().map((error) => error.message);
    expect(core).toHaveLength(1);
    for (const text of ["'One'", "'p'", "'IPlugin'", 'resolveAll']) expect(core[0]).toContain(text);
    expect(messagesViaCli(programOf()), 'CLI report').toEqual(core);
    expect(messagesViaLsp(programOf()), 'LSP diagnostic').toEqual(core);
    expect(messagesViaPlugin(), 'plugin error').toEqual(core);
    expect(messagesViaTransformer(programOf()), 'transformer error').toEqual(core);
  });

  it('P9 a consumer in a partial of a token the builder gives as multi only has one code and position on four surfaces', () => {
    useFixture(MULTI_PARTIAL_CONTAINER, MULTI_ONLY_CALLER);
    const expected = [{
      code: 'NEO_MULTI_REQUIRES_RESOLVE_ALL',
      severity: 'error',
      file: path.join(dir, 'container.ts').replace(/\\/g, '/'),
      start: MULTI_PARTIAL_CONTAINER.indexOf('token: One'),
    }];
    expect(viaCli(programOf())).toEqual(expected);
    expect(viaLsp(programOf())).toEqual(expected);
    expect(viaPlugin()).toEqual(expected);
    expect(viaTransformer(programOf())).toEqual(expected);
    const core = new Analyzer(programOf(), { root: process.cwd(), validation: 'strict' }).extractAllErrors().map((error) => error.message);
    expect(messagesViaCli(programOf()), 'CLI report').toEqual(core);
    expect(messagesViaLsp(programOf()), 'LSP diagnostic').toEqual(core);
    expect(messagesViaPlugin(), 'plugin error').toEqual(core);
    expect(messagesViaTransformer(programOf()), 'transformer error').toEqual(core);
  });

  it('P10 a multi token the parent provides too is accepted by the four surfaces', () => {
    useFixture(MULTI_PARENT_CONTAINER, MULTI_ONLY_CALLER);
    expect(viaCli(programOf())).toEqual([]);
    expect(viaLsp(programOf())).toEqual([]);
    expect(viaPlugin()).toEqual([]);
    expect(viaTransformer(programOf())).toEqual([]);
  });

  it('W13 the build rebuilds the node and the file of a validation error from its origin', async () => {
    // The snapshot refuses every graph the validator refuses, so the validator runs here on a graph it is made to read as
    // if its parent provided every token: the errors, their origins and the program are the real ones. One registration
    // is written in the file being built, the other in a partial the container extends.
    const PARTIAL = `
  import { definePartialConfig } from '@djodjonx/neosyringe';

  export class Shared {}

  export const partial = definePartialConfig({
    injections: [{ token: Shared }],
  });
`;
    const OWN = `
  import { defineBuilderConfig } from '@djodjonx/neosyringe';
  import { partial } from './partial';

  export class Own {}

  export const container = defineBuilderConfig({
    name: 'ValidatedContainer',
    extends: [partial],
    injections: [{ token: Own }],
  });
`;
    useFixture(OWN, MULTI_ONLY_CALLER);
    const partialFile = path.join(dir, 'partial.ts');
    writeFileSync(partialFile, PARTIAL);
    const { GraphValidator } = await import('@djodjonx/neosyringe-core/generator');
    const validate = GraphValidator.prototype.validateAll;
    const spy = vi.spyOn(GraphValidator.prototype, 'validateAll').mockImplementation(function (this: InstanceType<typeof GraphValidator>, graph) {
      return validate.call(this, { ...graph, parentProvidedTokens: new Set(graph.nodes.keys()) });
    });
    try {
      const plugin = neoSyringePlugin.vite({ project: 'tsconfig.json' });
      if (Array.isArray(plugin) || typeof plugin.transform !== 'function') throw new Error('hook transform attendu');
      const transform = plugin.transform as (code: string, id: string) => unknown;
      const failure = thrown(() => transform(OWN, path.join(dir, 'container.ts')));
      if (!(failure instanceof Error)) throw new Error('an Error was expected');
      expect(spy).toHaveBeenCalled();

      const registration = (text: string, file: string) => {
        const start = text.indexOf('{ token: ');
        const lines = text.slice(0, start).split('\n');
        return { start, printed: `${file}:${lines.length}:${(lines[lines.length - 1] ?? '').length + 1}` };
      };
      const own = registration(OWN, 'container.ts');
      const shared = registration(PARTIAL, 'partial.ts');
      const normalized = (name: string) => name.replace(/\\/g, '/');

      // The error of each registration carries the file the program holds under the name of its origin, and the innermost
      // node written there: the registration object.
      const carried = analysisErrorsOf(failure).map((error) => ({
        type: error.type,
        file: normalized(error.origin.file),
        start: error.origin.start,
        text: (normalized(error.origin.file).endsWith('partial.ts') ? PARTIAL : OWN).slice(error.origin.start, error.origin.start + error.origin.length),
      }));
      expect(carried).toEqual([
        { type: 'duplicate', file: normalized(partialFile), start: shared.start, text: '{ token: Shared }' },
        { type: 'duplicate', file: normalized(path.join(dir, 'container.ts')), start: own.start, text: '{ token: Own }' },
      ]);
      // The block prints the position of each one.
      expect(failure.message).toContain(`${shared.printed} error`);
      expect(failure.message).toContain(`${own.printed} error`);
    } finally {
      spy.mockRestore();
      rmSync(partialFile, { force: true });
    }
  });

  it('W11 the build names every blocking snapshot error, also the one the graph does not report', () => {
    useFixture(MIXED_CONTAINER, MIXED_CALLER);
    const plugin = neoSyringePlugin.vite({ project: 'tsconfig.json' });
    if (Array.isArray(plugin) || typeof plugin.transform !== 'function') throw new Error('hook transform attendu');
    const transform = plugin.transform as (code: string, id: string) => unknown;
    const failure = thrown(() => transform(MIXED_CONTAINER, path.join(dir, 'container.ts')));
    if (!(failure instanceof Error)) throw new Error('an Error was expected');
    const carried = analysisErrorsOf(failure);
    expect(carried.map((error) => error.type).sort()).toEqual(['duplicate', 'type-mismatch']);
    // One block per blocking snapshot error, as the CLI prints it.
    const blocks = failure.message.split('\n\n');
    expect(blocks).toHaveLength(2);
    expect(blocks).toContain([
      'container.ts:11:9 error NEO_DUPLICATE_PROVIDER',
      "Duplicate registration: 'Dup' is already registered.",
      "Fix: Keep one declaration of 'Dup': remove the duplicate.",
    ].join('\n'));
    expect(blocks).toContain([
      'container.ts:12:7 error type-mismatch',
      "Type mismatch: Provider '{ name: string; }' is not assignable to token type 'IPort'.",
      'Fix: Give the token a provider that has every member of its type, or register the provider under a token of its own type.',
    ].join('\n'));
  });
});
