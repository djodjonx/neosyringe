import { beforeAll, describe, expect, it } from 'vitest';
import { dirname } from 'node:path';
import * as ts from 'typescript';
import { Analyzer } from '../../src/analyzer/index';
import type { DependencyGraph } from '../../src/analyzer/types';
import { Generator } from '../../src/generator/Generator';
import { createFastProgram, warmLibCache } from '../fastProgram';
import { named, programOf } from '../helpers/t00-contract';
import { checkStrict, formatDiagnostic } from '../helpers/t23-program';
import { analysisContext } from '../helpers/analysisContext';

/**
 * T01 slots. Above the table threshold an open container gives each sync class singleton a numbered slot, per container and
 * per scope. The row of such a token in the static table answers the slot number; a row of any other registration (a factory,
 * an alias) stays its accessor. A filled slot with no listener is the answer; otherwise the accessor runs. The tests force the
 * table with `linearMax: 0` (S1 to S10) and run the generated class: what a user sees must not change, and each test also reads the
 * row of a class singleton, which is a number only when the slot path is written.
 */

const HEAD = `
import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
declare function defineBuilderConfig<T>(config: T): T;
declare function useInterface<T>(): T;
`;

const IMPORT_FROM_NEOSYRINGE = /import\s*\{[^}]*\}\s*from\s*'@djodjonx\/neosyringe';\s*/g;
const DESTROYED = 'NEO_CONTAINER_DESTROYED';
const FAILED = 'NEO_CONTAINER_FAILED';

interface Variant {
  /** Absent: the default of the Generator. */
  linearMax?: number;
}

const TABLE: Variant = { linearMax: 0 };
const DEFAULT: Variant = {};

let fileCounter = 0;

function programFor(files: ReadonlyMap<string, string>): ts.Program {
  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    strict: true,
    noImplicitAny: false,
  };
  const host = ts.createCompilerHost(options);
  const readSource = host.getSourceFile.bind(host);
  const exists = host.fileExists.bind(host);
  host.getSourceFile = (name, languageVersion, onError, shouldCreateNewSourceFile) => {
    const text = files.get(name);
    if (text !== undefined) return ts.createSourceFile(name, text, languageVersion, true);
    return readSource(name, languageVersion, onError, shouldCreateNewSourceFile);
  };
  host.fileExists = (name) => files.has(name) || exists(name);
  const directories = new Set([...files.keys()].map((name) => name.slice(0, name.lastIndexOf('/'))));
  const directoryExists = host.directoryExists?.bind(host);
  host.directoryExists = (name) => directories.has(name) || (directoryExists?.(name) ?? false);
  const readText = host.readFile.bind(host);
  host.readFile = (name) => files.get(name) ?? readText(name);
  return createFastProgram([...files.keys()], options, host);
}

function analyze(source: string): { fileName: string; graphs: DependencyGraph[] } {
  warmLibCache();
  fileCounter += 1;
  const fileName = `/virtual/t01s/case-${fileCounter}.ts`;
  const graphs = new Analyzer(programFor(new Map([[fileName, source]])), analysisContext()).extractAll().filter((graph) => graph.sourceFileName === fileName);
  return { fileName, graphs };
}

function generatorFor(graph: DependencyGraph, variant: Variant, inline: boolean, testOverrides: boolean): Generator {
  const dispatch = variant.linearMax === undefined ? undefined : { linearMax: variant.linearMax };
  return new Generator(graph, { directSymbolNames: inline, debugHelpers: false, testOverrides, dispatch });
}

/** The output of the container `box`, written to a file of its own. */
function render(source: string, variant: Variant): string {
  const { graphs } = analyze(source);
  return generatorFor(named(graphs, 'box'), variant, false, false).generate();
}

interface Box {
  resolve(token: unknown): unknown;
  createScope(): Box;
  destroy(): Promise<void>;
  initialize(): Promise<void>;
  on(event: 'resolve', listener: (token: unknown, instance: unknown) => void): () => void;
  /** Test overrides only. */
  override(token: unknown, factory: () => unknown): Promise<void>;
  clearOverrides(): Promise<void>;
}

function isBox(value: unknown): value is Box {
  if (typeof value !== 'object' || value === null) return false;
  return ['resolve', 'createScope', 'destroy', 'initialize'].every((member) => typeof Reflect.get(value, member) === 'function');
}

function read(value: unknown, key: string): unknown {
  const readable = (typeof value === 'object' && value !== null) || typeof value === 'function';
  return readable ? Reflect.get(value, key) : undefined;
}

function errorCode(error: unknown): string {
  const code = read(error, 'code');
  if (typeof code === 'string') return code;
  const name = read(error, 'name');
  return typeof name === 'string' ? name : String(error);
}

/** What a call answers, or the code it fails with. */
function outcome(run: () => unknown): unknown {
  try {
    return { ok: run() };
  } catch (error) {
    return { failed: errorCode(error) };
  }
}

async function outcomeAsync(run: () => Promise<unknown>): Promise<unknown> {
  try {
    return { ok: await run() };
  } catch (error) {
    return { failed: errorCode(error) };
  }
}

function execute(code: string): Record<string, unknown> {
  const js = ts.transpileModule(code.replace(IMPORT_FROM_NEOSYRINGE, ''), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const record: { exports: Record<string, unknown> } = { exports: {} };
  const run = new Function('module', 'exports', 'require', 'useInterface', js) as (
    module: typeof record,
    exports: typeof record.exports,
    require: (id: string) => unknown,
    useInterface: () => null,
  ) => void;
  run(record, record.exports, (id) => {
    throw new Error(`unexpected import ${id}`);
  }, () => null);
  return record.exports;
}

interface Built {
  code: string;
  exports: Readonly<Record<string, unknown>>;
  box: Box;
  /** The token the user's file exports under `name`. */
  token(name: string): unknown;
  /** What the user's file logged. */
  log(): string[];
  /** The row of `name` in the static table, read without a resolve. */
  row(name: string): unknown;
  close(): Promise<void>;
}

function classOf(box: object): object {
  const ctor: unknown = Reflect.get(Object.getPrototypeOf(box), 'constructor');
  if (typeof ctor !== 'function') throw new Error('container has no class');
  return ctor;
}

/** The static table of the container class, built on demand: the row a token has, as `_resolveInternal` reads it. */
function tableOf(box: object): ReadonlyMap<unknown, unknown> {
  const ctor = classOf(box);
  const method: unknown = Reflect.get(ctor, '__neoDispatchTable');
  if (typeof method !== 'function') throw new Error('the container class has no dispatch table');
  const table: unknown = Reflect.apply(method, ctor, []);
  if (!(table instanceof Map)) throw new Error('the dispatch table is not a Map');
  return table;
}

/** The way the build plugin writes a container: the generated class takes the place of the `defineBuilderConfig` statement. */
function build(source: string, variant: Variant, testOverrides = false): Built {
  const { graphs } = analyze(source);
  const graph = named(graphs, 'box');
  const start = graph.variableStatementStart;
  const end = graph.defineBuilderConfigEnd;
  if (start === undefined || end === undefined) throw new Error('missing container position');
  const generator = generatorFor(graph, variant, true, testOverrides);
  const code = `${source.slice(0, start)}${generator.generate()}\nexport const box = ${generator.generateInstantiation()};${source.slice(end)}`;
  const exports = execute(code);
  const box = exports['box'];
  if (!isBox(box)) throw new Error('export box is not a container');
  return {
    code,
    exports,
    box,
    token: (name) => exports[name],
    log: () => {
      const logged = exports['log'];
      return Array.isArray(logged) ? logged.map(String) : [];
    },
    row: (name) => tableOf(box).get(exports[name]),
    close: async () => {
      try {
        await box.destroy();
      } catch (error) {
        if (errorCode(error) !== DESTROYED) throw error;
      }
    },
  };
}

async function withBuilt<T>(
  source: string,
  variant: Variant,
  testOverrides: boolean,
  scenario: (built: Built) => Promise<T> | T,
): Promise<T> {
  const built = build(source, variant, testOverrides);
  try {
    return await scenario(built);
  } finally {
    await built.close();
  }
}

/** A class singleton `Dep`, a class `Svc` that reads it, and a factory singleton `Fac`. Each class logs its disposal. */
const BASIC = `${HEAD}
export const log: string[] = [];
let count = 0;
export class Dep { readonly id = ++count; dispose() { log.push('Dep#' + this.id); } }
export class Svc { readonly id = ++count; constructor(readonly dep: Dep) {} dispose() { log.push('Svc#' + this.id); } }
export class Fac { readonly n = 1; }
export const box = defineBuilderConfig({
  name: 'Box',
  injections: [{ token: Dep }, { token: Svc }, { token: Fac, useFactory: true, dependencies: [], provider: () => ({ n: 1 }) }],
});
`;

/** `Engine` and `Port`, an alias of it. */
const ALIASED = `${HEAD}
export const log: string[] = [];
export class Engine { readonly id: string = 'engine'; }
export class Port { readonly id: string = 'engine'; }
export const box = defineBuilderConfig({
  name: 'Box',
  injections: [{ token: Engine }, { token: Port, useExisting: Engine }],
});
`;

/** `Dep` and `Late`, an async factory that reads it. With `failing`, the first `initialize()` throws once the `Dep` is built. */
function asyncSource(failing: boolean): string {
  return `${HEAD}
export const log: string[] = [];
let count = 0;
export class Dep { readonly id = ++count; dispose() { log.push('Dep#' + this.id); } }
export class Late { readonly ready = true; }
export const box = defineBuilderConfig({
  name: 'Box',
  injections: [
    { token: Dep },
    { token: Late, useFactory: true, dependencies: [Dep], provider: async (): Promise<Late> => {
      ${failing ? "throw new Error('boom');" : 'return new Late();'}
    } },
  ],
});
`;
}

/** An open container of `count` class singletons `K0..`. */
function openSource(count: number): string {
  const classes = Array.from({ length: count }, (_, index) => `export class K${index} { readonly slot = ${index}; }`).join('\n');
  const injections = Array.from({ length: count }, (_, index) => `{ token: K${index} }`).join(', ');
  return `${HEAD}
${classes}
export const box = defineBuilderConfig({ name: 'Box', injections: [${injections}] });
`;
}

function idOf(value: unknown): unknown {
  return read(value, 'id');
}

describe('T01 slots', () => {
  beforeAll(() => {
    warmLibCache();
  });

  it('S1 class row a number, factory row an accessor', async () => {
    await withBuilt(BASIC, TABLE, false, (built) => {
      const first = built.box.resolve(built.token('Svc'));
      expect(built.box.resolve(built.token('Svc'))).toBe(first);
      const rows = [built.row('Dep'), built.row('Svc')];
      for (const row of rows) expect(typeof row).toBe('number');
      expect(new Set(rows).size).toBe(2);
      expect(typeof built.row('Fac')).toBe('function');
      const scope = built.box.createScope();
      expect(Reflect.ownKeys(scope)).toEqual(Reflect.ownKeys(built.box));
      expect(Reflect.ownKeys(built.box)).not.toContain('__neoDispatch');
      expect(built.code.match(/private static __neoDispatch\b/g)).toHaveLength(1);
    });
  });

  it('S2 root and two scopes', async () => {
    await withBuilt(BASIC, TABLE, false, (built) => {
      const svc = built.token('Svc');
      expect(typeof built.row('Svc')).toBe('number');
      const first = built.box.createScope();
      const second = built.box.createScope();
      const rootSvc = built.box.resolve(svc);
      const firstSvc = first.resolve(svc);
      const secondSvc = second.resolve(svc);
      expect(new Set([rootSvc, firstSvc, secondSvc]).size).toBe(3);
      expect(first.resolve(svc)).toBe(firstSvc);
      expect(second.resolve(svc)).toBe(secondSvc);
      expect(built.box.resolve(svc)).toBe(rootSvc);
      expect(read(firstSvc, 'dep')).toBe(first.resolve(built.token('Dep')));
      expect(read(secondSvc, 'dep')).not.toBe(read(firstSvc, 'dep'));
    });
  });

  it('S3 destroy disposes once, then refuses', async () => {
    await withBuilt(BASIC, TABLE, false, async (built) => {
      expect(typeof built.row('Dep')).toBe('number');
      const svc = built.token('Svc');
      const keys = Reflect.ownKeys(built.box);
      built.box.resolve(svc);
      await built.box.destroy();
      // The consumer is disposed before what it reads, each once.
      expect(built.log()).toEqual(['Svc#2', 'Dep#1']);
      expect(outcome(() => built.box.resolve(svc))).toEqual({ failed: DESTROYED });
      expect(Reflect.ownKeys(built.box)).toEqual(keys);
      await built.box.destroy();
      expect(built.log()).toEqual(['Svc#2', 'Dep#1']);
    });
  });

  it('S4 override, clearOverrides, fresh instance', async () => {
    await withBuilt(BASIC, TABLE, true, async (built) => {
      expect(typeof built.row('Dep')).toBe('number');
      const dep = built.token('Dep');
      const real = built.box.resolve(dep);
      const mock = { id: 'mock' };
      await built.box.override(dep, () => mock);
      expect(built.box.resolve(dep)).toBe(mock);
      expect(built.log()).toEqual(['Dep#1']);
      await built.box.clearOverrides();
      const fresh = built.box.resolve(dep);
      expect(fresh).not.toBe(mock);
      expect(fresh).not.toBe(real);
      expect(idOf(fresh)).toBe(2);
      expect(built.box.resolve(dep)).toBe(fresh);
    });
  });

  it('S5 listener sees build and hit', async () => {
    await withBuilt(BASIC, TABLE, false, (built) => {
      expect(typeof built.row('Svc')).toBe('number');
      const svc = built.token('Svc');
      const dep = built.token('Dep');
      // Added before the instance is cached: the build and then each hit are events.
      const before: Array<[unknown, unknown]> = [];
      const stop = built.box.on('resolve', (token, instance) => before.push([token, instance]));
      const created = built.box.resolve(svc);
      const createdDep = read(created, 'dep');
      expect(before).toEqual([[dep, createdDep], [svc, created]]);
      expect(built.box.resolve(svc)).toBe(created);
      expect(before.slice(2)).toEqual([[svc, created]]);
      stop();
      expect(built.box.resolve(svc)).toBe(created);
      expect(before).toHaveLength(3);
      // Added after the instance is cached: a hit is an event too.
      const after: Array<[unknown, unknown]> = [];
      built.box.on('resolve', (token, instance) => after.push([token, instance]));
      expect(built.box.resolve(svc)).toBe(created);
      expect(after).toEqual([[svc, created]]);
    });
  });

  it('S6 a destroyed scope, the sibling keeps its own', async () => {
    await withBuilt(BASIC, TABLE, false, async (built) => {
      expect(typeof built.row('Svc')).toBe('number');
      const svc = built.token('Svc');
      const first = built.box.createScope();
      const second = built.box.createScope();
      const inFirst = first.resolve(svc);
      const inSecond = second.resolve(svc);
      await first.destroy();
      expect(outcome(() => first.resolve(svc))).toEqual({ failed: DESTROYED });
      expect(second.resolve(svc)).toBe(inSecond);
      expect(inSecond).not.toBe(inFirst);
      // The scope's disposal reached its own instances only.
      expect(built.log()).toEqual([`Svc#${String(idOf(inFirst))}`, `Dep#${String(idOf(read(inFirst, 'dep')))}`]);
      const root = built.box.resolve(svc);
      expect(root).not.toBe(inSecond);
      expect(second.resolve(svc)).toBe(inSecond);
    });
  });

  it('S7 slot output passes checkStrict', () => {
    const dir = '/virtual/t01-slots';
    const userFile = 'slots.ts';
    const userPath = `${dir}/${userFile}`;
    const graphs = new Analyzer(programOf(userPath, BASIC), analysisContext()).extractAll();
    const diagnostics = (testOverrides: boolean): string[] => {
      const generator = new Generator(named(graphs, 'box'), {
        directSymbolNames: false,
        outputDir: dirname(userPath),
        debugHelpers: true,
        testOverrides,
        dispatch: { linearMax: 0 },
      });
      return checkStrict({
        dir,
        userSource: { file: userFile, text: BASIC },
        outputs: [{ file: 'box.out.ts', code: generator.generate() }],
        consumer: { file: 'consumer.ts', code: 'export {};\n' },
      }).map(formatDiagnostic);
    };
    expect(diagnostics(false)).toEqual([]);
    expect(diagnostics(true)).toEqual([]);
    // The output that was type-checked is the slot output: its class rows are numbers.
    expect(typeof build(BASIC, TABLE).row('Dep')).toBe('number');
  });

  it('S8 reconfigure, new instance; failed initialize stays failed', async () => {
    await withBuilt(BASIC, TABLE, true, async (built) => {
      expect(typeof built.row('Svc')).toBe('number');
      const svc = built.token('Svc');
      const old = built.box.resolve(svc);
      await built.box.override(built.token('Fac'), () => ({ n: 2 }));
      expect(built.log()).toEqual(['Svc#2', 'Dep#1']);
      const fresh = built.box.resolve(svc);
      expect(fresh).not.toBe(old);
      expect(idOf(fresh)).toBe(4);
      expect(built.box.resolve(svc)).toBe(fresh);
    });
    await withBuilt(asyncSource(true), TABLE, false, async (built) => {
      expect(typeof built.row('Dep')).toBe('number');
      const first = await outcomeAsync(() => built.box.initialize());
      expect(first).toEqual({ failed: 'Error' });
      // The retry answers the failure it recorded and builds nothing: the instance the rollback disposed is not built again.
      expect(await outcomeAsync(() => built.box.initialize())).toEqual({ failed: 'Error' });
      expect(outcome(() => built.box.resolve(built.token('Dep')))).toEqual({ failed: FAILED });
      expect(built.log()).toEqual(['Dep#1']);
    });
  });

  it('S9 async container, sync class slot, rollback', async () => {
    await withBuilt(asyncSource(false), TABLE, false, async (built) => {
      expect(typeof built.row('Dep')).toBe('number');
      await built.box.initialize();
      const dep = built.box.resolve(built.token('Dep'));
      expect(built.box.resolve(built.token('Dep'))).toBe(dep);
      expect(read(built.box.resolve(built.token('Late')), 'ready')).toBe(true);
    });
    await withBuilt(asyncSource(true), TABLE, false, async (built) => {
      expect(typeof built.row('Dep')).toBe('number');
      expect(await outcomeAsync(() => built.box.initialize())).toEqual({ failed: 'Error' });
      // The rollback read the slot of the `Dep` the step built, disposed it once and emptied the slot.
      expect(built.log()).toEqual(['Dep#1']);
      await built.box.destroy();
      expect(built.log()).toEqual(['Dep#1']);
    });
  });

  it('S10 alias and target share one instance', async () => {
    await withBuilt(ALIASED, TABLE, false, (built) => {
      expect(typeof built.row('Engine')).toBe('number');
      // An alias has no state: its row is its accessor.
      expect(typeof built.row('Port')).toBe('function');
      const viaAlias = built.box.resolve(built.token('Port'));
      const direct = built.box.resolve(built.token('Engine'));
      expect(viaAlias).toBe(direct);
      expect(built.box.resolve(built.token('Port'))).toBe(direct);
      expect(idOf(direct)).toBe('engine');
    });
  });

  it('S11 128 rows are the linear cases, 129 rows are slots', async () => {
    // At the threshold nothing moves: no table, no slot, the output of a build that never has one.
    // A token id holds the hash of its file: the list of second keys writes the ids.
    const same = (code: string): string => code.replace(/case-\d+/g, 'case').replace(/("K\d+)_[0-9a-f]{8}"/g, '$1"');
    const at = render(openSource(128), DEFAULT);
    expect(same(at)).toBe(same(render(openSource(128), { linearMax: Infinity })));
    expect(at).not.toContain('__neoDispatch');
    await withBuilt(openSource(128), DEFAULT, false, (built) => {
      expect(Reflect.get(classOf(built.box), '__neoDispatchTable')).toBeUndefined();
      const last = built.box.resolve(built.token('K127'));
      expect(read(last, 'slot')).toBe(127);
      expect(built.box.resolve(built.token('K127'))).toBe(last);
    });
    // One more row is the table, and every class row of it is a slot number.
    await withBuilt(openSource(129), DEFAULT, false, (built) => {
      const rows = Array.from({ length: 129 }, (_, index) => built.row(`K${index}`));
      for (const row of rows) expect(typeof row).toBe('number');
      expect(new Set(rows).size).toBe(129);
      const last = built.box.resolve(built.token('K128'));
      expect(read(last, 'slot')).toBe(128);
      expect(built.box.resolve(built.token('K128'))).toBe(last);
      expect(built.box.resolve(built.token('K0'))).not.toBe(last);
    });
  });

  it('S12 a read answered from the cache is dropped by a reconfiguration', async () => {
    await withBuilt(BASIC, TABLE, true, async (built) => {
      expect(typeof built.row('Svc')).toBe('number');
      const svc = built.token('Svc');
      const dep = built.token('Dep');
      // The cache of reads is filled from the second miss of a container: read each token until a read is a hit.
      const warm = [built.box.resolve(dep), built.box.resolve(svc), built.box.resolve(dep), built.box.resolve(svc)];
      expect(warm[2]).toBe(warm[0]);
      expect(warm[3]).toBe(warm[1]);
      expect(built.box.resolve(svc)).toBe(warm[1]);
      // A reconfiguration disposes both and empties the container: the next read builds new ones, it does not answer the old.
      await built.box.override(built.token('Fac'), () => ({ n: 2 }));
      expect(built.log()).toEqual(['Svc#2', 'Dep#1']);
      const fresh = built.box.resolve(svc);
      expect(fresh).not.toBe(warm[1]);
      expect(built.box.resolve(dep)).not.toBe(warm[0]);
      expect(read(fresh, 'dep')).toBe(built.box.resolve(dep));
      expect(built.box.resolve(svc)).toBe(fresh);
      // A mock of a cached token wins, and once the override is cleared the real token is built again.
      const real = built.box.resolve(dep);
      const mock = { id: 'mock' };
      await built.box.override(dep, () => mock);
      expect(built.box.resolve(dep)).toBe(mock);
      expect(built.box.resolve(dep)).toBe(mock);
      await built.box.clearOverrides();
      const again = built.box.resolve(dep);
      expect(again).not.toBe(mock);
      expect(again).not.toBe(real);
      expect(built.box.resolve(dep)).toBe(again);
    });
  });
});
