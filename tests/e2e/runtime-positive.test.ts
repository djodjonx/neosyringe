/**
 * Runtime proof for the generated container, before any stale text or snapshot
 * is updated. Each test executes the container and asserts a value.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import * as ts from 'typescript';
import { Generator } from '../../packages/core/src/generator/Generator';
import type { DependencyGraph, ServiceDefinition } from '../../packages/core/src/analyzer/types';
import { executeFixture } from './helpers/execute-fixture';

const PARENT_ONLY = `
import { defineBuilderConfig } from '@djodjonx/neosyringe';

class ParentOnly {
  readonly value = 7;
}

export const parent = defineBuilderConfig({
  injections: [{ token: ParentOnly }],
});

class ChildOnly {}

export const child = defineBuilderConfig({
  name: 'ChildApp',
  useContainer: parent,
  injections: [{ token: ChildOnly }],
});

export function run() {
  return child.resolve(ParentOnly).value;
}
`;

const MISSING_DEPENDENCY = `
import { defineBuilderConfig } from '@djodjonx/neosyringe';

class MissingDependency {}
class ServiceA {
  constructor(public dep: MissingDependency) {}
}

export const c = defineBuilderConfig({
  injections: [{ token: ServiceA }],
});

export function run() {
  return 0;
}
`;

const MISSING_SERVICE = `
import { defineBuilderConfig, declareContainerTokens } from '@djodjonx/neosyringe';

class AuthService {}
class MissingService {}

const legacy = declareContainerTokens<{ AuthService: AuthService }>({
  resolve() {
    return new AuthService();
  },
});

class UserService {
  constructor(public auth: AuthService, public missing: MissingService) {}
}

export const container = defineBuilderConfig({
  name: 'AppWithTsyringe',
  useContainer: legacy,
  injections: [{ token: UserService }],
});

export function run() {
  return 0;
}
`;

function namedSource(name: string, withParent: boolean): string {
  const parent = withParent
    ? `
class Present {}
export const parent = defineBuilderConfig({
  injections: [{ token: Present }],
});
`
    : `
class Present {}
`;
  const useContainer = withParent ? 'useContainer: parent,' : '';
  const childToken = withParent ? 'ChildLocal' : 'Present';
  const childClass = withParent ? 'class ChildLocal {}' : '';
  return `
import { defineBuilderConfig } from '@djodjonx/neosyringe';
${parent}
${childClass}
class MissingToken {
  marker() { return 'SHOULD_NOT_APPEAR_IN_ERROR'; }
}
export const c = defineBuilderConfig({
  name: '${name}',
  ${useContainer}
  injections: [{ token: ${childToken} }],
});
export function run() {
  const get = () => c;
  return get().resolve(MissingToken);
}
`;
}

const RESOLVE_ALL_SINGLE = `
import { defineBuilderConfig } from '@djodjonx/neosyringe';

class Present {}

export const c = defineBuilderConfig({
  injections: [{ token: Present }],
});

export function run() {
  return c.resolveAll(Present);
}
`;

const RESOLVE_ALL_MULTI = `
import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';

interface IPlugin { id: number }
class AuthPlugin implements IPlugin { id = 1; }
class LogPlugin implements IPlugin { id = 2; }

export const c = defineBuilderConfig({
  injections: [
    { token: useInterface<IPlugin>(), provider: AuthPlugin, multi: true },
    { token: useInterface<IPlugin>(), provider: LogPlugin, multi: true },
  ],
});

export function run() {
  return c.resolveAll(useInterface<IPlugin>()).map((plugin: IPlugin) => plugin.id);
}
`;

const LEGACY_RETHROW = `
import { defineBuilderConfig, declareContainerTokens } from '@djodjonx/neosyringe';

class Local {}
class MissingToken {}

const legacy = declareContainerTokens<Record<string, never>>({
  resolve() {
    throw new Error('legacy-boom');
  },
});

export const c = defineBuilderConfig({
  name: 'ChildApp',
  useContainer: legacy,
  injections: [{ token: Local }],
});

export function run() {
  const get = () => c;
  return get().resolve(MissingToken);
}
`;

const LEGACY_CONSTRUCTOR = `
import { defineBuilderConfig, declareContainerTokens } from '@djodjonx/neosyringe';

class LegacyService {}

const marker = { tag: 'legacy-marker' };
globalThis.__neoLegacyMarker = marker;

const legacy = declareContainerTokens<{ LegacyService: LegacyService }>({
  resolve: () => marker,
});

class NewService {
  constructor(public l: LegacyService) {}
}

export const c = defineBuilderConfig({
  useContainer: legacy,
  injections: [{ token: NewService }],
});

export function run() {
  return c.resolve(NewService).l;
}
`;

const LEGACY_SWALLOW = `
import { defineBuilderConfig, declareContainerTokens } from '@djodjonx/neosyringe';

class Local {}
class MissingToken {}

const legacy = declareContainerTokens<Record<string, never>>({
  resolve() {
    const error = new Error('from-legacy-not-found');
    error.name = 'NeoServiceNotFoundError';
    throw error;
  },
});

export const c = defineBuilderConfig({
  name: 'ChildApp',
  useContainer: legacy,
  injections: [{ token: Local }],
});

export function run() {
  const get = () => c;
  return get().resolve(MissingToken);
}
`;

function diagnosticOf(outcome: Awaited<ReturnType<typeof executeFixture>>): string {
  return outcome.phase === 'build' ? outcome.diagnostic : '';
}

function runtimeErrorOf(outcome: Awaited<ReturnType<typeof executeFixture>>): string {
  return outcome.phase === 'runtime' ? outcome.error : '';
}

describe('T13 runtime proof', () => {
  it('T13-A02 parent-only class resolves through the child', async () => {
    const outcome = await executeFixture(PARENT_ONLY);
    expect(outcome.phase).toBe('ok');
    expect(outcome.phase === 'ok' ? outcome.value : undefined).toBe(7);
  });

  it("T13-A02 build diagnostic contains Missing injection: 'MissingDependency'", async () => {
    const outcome = await executeFixture(MISSING_DEPENDENCY);
    expect(diagnosticOf(outcome)).toContain("Missing injection: 'MissingDependency'");
  });

  it("T13-A02 build diagnostic contains Missing injection: 'MissingService'", async () => {
    const outcome = await executeFixture(MISSING_SERVICE);
    expect(diagnosticOf(outcome)).toContain("Missing injection: 'MissingService'");
  });

  it('T13-A02 name Application reaches the runtime', async () => {
    const outcome = await executeFixture(namedSource('Application', false), { validation: 'compatible' });
    expect(runtimeErrorOf(outcome)).toContain('[Application]');
  });

  it('T13-A02 name ReportingApp reaches the runtime', async () => {
    const outcome = await executeFixture(namedSource('ReportingApp', false), { validation: 'compatible' });
    expect(runtimeErrorOf(outcome)).toContain('[ReportingApp]');
  });

  it('T13-A02 name AppContainer standalone reaches the runtime', async () => {
    const outcome = await executeFixture(namedSource('AppContainer', false), { validation: 'compatible' });
    expect(runtimeErrorOf(outcome)).toContain('[AppContainer]');
  });

  it('T13-A02 name AppContainer parent reaches the runtime', async () => {
    const outcome = await executeFixture(namedSource('AppContainer', true), { validation: 'compatible' });
    expect(runtimeErrorOf(outcome)).toContain('[AppContainer]');
  });

  it('T13-A02 name AppWithTsyringe reaches the runtime', async () => {
    const outcome = await executeFixture(namedSource('AppWithTsyringe', false), { validation: 'compatible' });
    expect(runtimeErrorOf(outcome)).toContain('[AppWithTsyringe]');
  });

  it('T13-A02 formatToken keeps the class name and drops its source', async () => {
    const outcome = await executeFixture(namedSource('SimpleApp', false), { validation: 'compatible' });
    const error = runtimeErrorOf(outcome);
    expect(error).toContain('Service not found or token not registered: MissingToken');
    expect(error).not.toContain('SHOULD_NOT_APPEAR_IN_ERROR');
  });

  it('T13-A02 resolveAll of a token that is not multi fails the build', async () => {
    const outcome = await executeFixture(RESOLVE_ALL_SINGLE);
    expect(diagnosticOf(outcome)).toContain("NEO_MULTI_REQUIRES_RESOLVE_ALL: 'Present' is registered without multi: true");
  });

  it('T13-A02 resolveAll returns each multi provider', async () => {
    const outcome = await executeFixture(RESOLVE_ALL_MULTI);
    expect(outcome.phase).toBe('ok');
    expect(outcome.phase === 'ok' ? outcome.value : undefined).toEqual([1, 2]);
  });

  it('T13-A02 legacy error that is not NeoServiceNotFoundError is rethrown', async () => {
    const outcome = await executeFixture(LEGACY_RETHROW, { validation: 'compatible' });
    expect(runtimeErrorOf(outcome)).toContain('legacy-boom');
  });

  it('T13-A02 legacy constructor receives the marked instance', async () => {
    try {
      const outcome = await executeFixture(LEGACY_CONSTRUCTOR);
      expect(outcome.phase).toBe('ok');
      const marker = (globalThis as { __neoLegacyMarker?: unknown }).__neoLegacyMarker;
      expect(outcome.phase === 'ok' ? outcome.value : undefined).toBe(marker);
    } finally {
      delete (globalThis as { __neoLegacyMarker?: unknown }).__neoLegacyMarker;
    }
  });

  it('T13-A02 legacy NeoServiceNotFoundError is swallowed and the child reports its own name', async () => {
    const error = runtimeErrorOf(await executeFixture(LEGACY_SWALLOW, { validation: 'compatible' }));
    expect(error).toContain('[ChildApp]');
    expect(error).not.toContain('from-legacy-not-found');
  });

  it('T13-A02 production guard empties _graph and _dependencyGraph', () => {
    const service: ServiceDefinition = {
      tokenId: 'ILogger_abc123',
      type: 'value',
      valueSource: '"real-logger"',
      lifecycle: 'singleton',
      isInterfaceToken: true,
    };
    const graph: DependencyGraph = {
      containerId: 'Test',
      containerName: 'SimpleApp',
      nodes: new Map([['ILogger_abc123', { service, dependencies: [] }]]),
      roots: ['ILogger_abc123'],
      exportedVariableName: 'container',
      variableExportModifier: 'export',
    };
    const tsCode = new Generator(graph, { directSymbolNames: false }).generate();
    const jsCode = ts.transpileModule(tsCode, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    const module = { exports: {} as { container?: {
      resolve: (token: unknown) => unknown;
      _graph: unknown;
      _dependencyGraph: unknown;
    } } };
    // eslint-disable-next-line no-new-func
    new Function('module', 'exports', 'require', jsCode)(module, module.exports, () => ({}));
    const container = module.exports.container;
    if (container === undefined) throw new Error('generated container was not exported');

    const openGraph = container._graph;
    const openEdges = container._dependencyGraph;
    vi.stubEnv('NODE_ENV', 'production');
    const closedGraph = container._graph;
    const closedEdges = container._dependencyGraph;
    vi.unstubAllEnvs();

    expect(openGraph).toEqual(['ILogger_abc123']);
    expect(openEdges).toEqual([{ token: 'ILogger_abc123', dependencies: [] }]);
    expect(closedGraph).toEqual([]);
    expect(closedEdges).toEqual([]);

    let caught: unknown;
    try {
      container.resolve('MissingService_abc123');
    } catch (error) {
      caught = error;
    }
    if (!(caught instanceof Error)) throw new Error('resolve did not throw');
    expect(caught.name).toBe('NeoServiceNotFoundError');
    expect(caught.message).toBe(
      '[SimpleApp] Service not found or token not registered: MissingService',
    );
  });

  it('abstract token with a concrete provider resolves the subclass', async () => {
    const outcome = await executeFixture(`
import { defineBuilderConfig } from '@djodjonx/neosyringe';

export abstract class Base { abstract go(): string }
export class Impl extends Base { go() { return 'ok' } }

export const c = defineBuilderConfig({
  injections: [{ token: Base, provider: Impl }],
});

export async function run() {
  const first = c.resolve(Base);
  const value = first instanceof Impl && c.resolve(Base) === first;
  await c.destroy();
  return value;
}
`);
    expect(outcome.phase).toBe('ok');
    expect(outcome.phase === 'ok' ? outcome.value : undefined).toBe(true);
  }, 30_000);

  it('build fails on an abstract token alone', async () => {
    const outcome = await executeFixture(`
import { defineBuilderConfig } from '@djodjonx/neosyringe';

export abstract class Base { abstract go(): string }

export const c = defineBuilderConfig({
  injections: [{ token: Base }],
});

export function run() {
  return 0;
}
`);
    expect(outcome.phase).toBe('build');
    expect(diagnosticOf(outcome)).toContain(
      "Type mismatch: 'Base' is abstract and cannot be instantiated. Add a concrete provider, or a factory.",
    );
  }, 30_000);

  it('build fails on an abstract provider for an interface', async () => {
    const outcome = await executeFixture(`
import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';

export interface IRunner { go(): string }
export abstract class AbstractRunner implements IRunner { abstract go(): string }

export const c = defineBuilderConfig({
  injections: [{ token: useInterface<IRunner>(), provider: AbstractRunner }],
});

export function run() {
  return 0;
}
`);
    expect(outcome.phase).toBe('build');
    expect(diagnosticOf(outcome)).toContain(
      "Type mismatch: 'AbstractRunner' is abstract and cannot be instantiated. Add a concrete provider, or a factory.",
    );
  }, 30_000);
});

/** The reproduction of issue 72: a real plugin transform, then a child process. */
const T72_REPRO = `
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const SOURCE = \`
import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
export const log: string[] = [];
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
interface Tx { dispose(): Promise<void> }
interface Lock { dispose(): Promise<void> }
export const tx = useInterface<Tx>();
export const lock = useInterface<Lock>();
export class Flush { dispose(): void { return sleep(30).then(() => { log.push('flushed'); }) as unknown as void; } }
export class Quit { dispose(): void { return sleep(2).then(() => { throw new Error('quit failed'); }) as unknown as void; } }
export const requests = defineBuilderConfig({
  name: 'Requests',
  injections: [
    { token: lock, useFactory: true, dependencies: [], provider: () => ({ async dispose() { await sleep(2); throw new Error('lock already released'); } }) },
    { token: tx, useFactory: true, dependencies: [], provider: () => ({ async dispose() { await sleep(30); log.push('tx committed'); } }) },
    { token: Quit }, { token: Flush },
  ],
});
\`;

const mode = process.argv[2];
const root = process.cwd();
const req = createRequire(pathToFileURL(path.join(root, 'packages/unplugin/package.json')).href);
// The output is compiled with the TypeScript of the repository root: req is the plugin's, which holds 7.1.2 in the job.
const ts = createRequire(pathToFileURL(path.join(root, 'package.json')).href)('typescript');
const { neoSyringePlugin } = await import(pathToFileURL(path.join(root, 'packages/unplugin/dist/index.mjs')).href);
const plugin = neoSyringePlugin.vite({
  project: path.join(root, 'tests/e2e/fixtures/tsconfig.harness.json'),
  observation: mode === 'observe',
  testOverrides: mode === 'override',
});
const out = plugin.transform(SOURCE, path.join(root, 'tests/e2e/fixtures/repro.ts'));
const js = ts.transpileModule(typeof out === 'string' ? out : out.code, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const m = {};
new Function('exports', 'require', js)(m, req);

process.on('exit', (code) => console.log('exit code', code, '| log', JSON.stringify(m.log)));
const box = m.requests.createScope();
if (mode === 'observe') box.observe(() => {});
if (mode === 'void') { box.resolve(m.Flush); box.resolve(m.Quit); } else { box.resolve(m.tx); box.resolve(m.lock); }
try {
  await (mode === 'override' ? box.override(m.Flush, () => ({ dispose() {} })) : box.destroy());
  console.log('settled: resolved');
} catch (error) {
  console.log('settled: rejected', error.constructor.name, error.errors?.map((e) => e.message));
}
`;

describe('T72 a rejecting disposer does not kill the process', () => {
  it('T72 destroy, observe, override and a void dispose settle as an AggregateError', () => {
    const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
    const dir = mkdtempSync(path.join(tmpdir(), 't72-'));
    const file = path.join(dir, 'repro.mjs');
    writeFileSync(file, T72_REPRO);
    try {
      for (const mode of ['', 'observe', 'override', 'void']) {
        const args = mode === '' ? [file] : [file, mode];
        const childEnv: NodeJS.ProcessEnv = { ...process.env, NO_COLOR: '1' };
        delete childEnv.FORCE_COLOR;
        const result = spawnSync(process.execPath, args, { cwd: repoRoot, encoding: 'utf8', timeout: 50_000, env: childEnv });
        const label = mode === '' ? 'destroy' : mode;
        const failure = mode === 'void' ? 'quit failed' : 'lock already released';
        const slowLog = mode === 'void' ? '["flushed"]' : '["tx committed"]';
        expect(result.error, `${label}\n${result.stdout}\n${result.stderr}`).toBeUndefined();
        expect(result.status, `${label}\n${result.stdout}\n${result.stderr}`).toBe(0);
        expect(result.stdout, label).toContain(`settled: rejected AggregateError [ '${failure}' ]`);
        expect(result.stdout, label).toContain(`exit code 0 | log ${slowLog}`);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});
