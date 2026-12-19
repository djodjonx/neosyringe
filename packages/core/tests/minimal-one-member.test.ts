import { afterEach, describe, expect, it } from 'vitest';
import * as ts from 'typescript';
import { Analyzer } from '../src/analyzer/Analyzer';
import { Generator } from '../src/generator/Generator';
import { named, programOf } from './helpers/t00-contract';
import { warmLibCache } from './fastProgram';
import { membersOf } from './helpers/short-members';
import { analysisContext } from './helpers/analysisContext';

/**
 * Minimal profile: a creator that has one caller is written inside its `_direct_` accessor, so a sync class service
 * is one member, as in the full open profile. A creator with another caller keeps its method: an async singleton
 * (the initialize step calls it), an eager root (the eager line calls it).
 */

type Mode = 'open' | 'closed';

interface Box {
  initialize: () => Promise<void>;
  resolve: (token: unknown) => unknown;
  destroy: () => Promise<void>;
}

interface Emitted {
  readonly code: string;
  readonly instantiation: string;
}

const STUB = `
  import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
  declare function defineBuilderConfig<T>(config: T): T;
  declare function useInterface<T>(): T;
`;

let fileSeq = 0;

function emit(source: string): Emitted {
  warmLibCache();
  fileSeq += 1;
  const graphs = new Analyzer(programOf(`/virtual/minimal-one-member/${fileSeq}.ts`, source), analysisContext()).extractAll();
  const generator = new Generator(named(graphs, 'box'), { directSymbolNames: false, debugHelpers: false, testOverrides: false });
  return { code: generator.generate(), instantiation: generator.generateInstantiation() };
}

function config(mode: Mode, classes: string, injections: string, optimization = '', extra = ''): string {
  const tuning = optimization === '' ? (mode === 'open' ? "optimization: { mode: 'open' }," : '') : optimization;
  return `${STUB}
    ${classes}
    export const box = defineBuilderConfig({
      name: 'MinimalOneMember',
      runtime: { profile: 'minimal' },
      ${tuning}
      ${extra}
      injections: [${injections}],
    });
  `;
}

/** Runs the generated module. `scope` binds the free names of the user's file (a parent container). */
function load(emitted: Emitted, modules: object, scope: Record<string, unknown> = {}): Box {
  const js = ts.transpileModule(`${emitted.code}\nexport const __make = () => ${emitted.instantiation};\n`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: false },
  }).outputText;
  const record: { exports: Record<string, (() => Box) | undefined> } = { exports: {} };
  const names = Object.keys(scope);
  const run = new Function('module', 'exports', 'require', ...names, js) as (
    module: typeof record,
    exports: typeof record.exports,
    require: (id: string) => object,
    ...values: unknown[]
  ) => void;
  run(record, record.exports, () => modules, ...names.map((name) => scope[name]));
  const make = record.exports.__make;
  if (!make) throw new Error('generated module did not export the container');
  const box = make();
  opened.push(box);
  return box;
}

const opened: Box[] = [];

afterEach(async () => {
  const errors: unknown[] = [];
  for (const box of opened.splice(0).reverse()) {
    try {
      await box.destroy();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length > 0) throw errors[0];
});

const creators = (code: string) => membersOf(code, 'factory').filter((member) => member.text.startsWith('private '));
const directs = (code: string) => membersOf(code, 'direct').filter((member) => member.text.startsWith('private '));

const CHAIN = `
  export class MomLeaf { n = 1; }
  export class MomMid { leaf: MomLeaf; constructor(leaf: MomLeaf) { this.leaf = leaf; } }
  export class MomTop { mid: MomMid; constructor(mid: MomMid) { this.mid = mid; } }
`;
const CHAIN_INJECTIONS = '{ token: MomLeaf }, { token: MomMid }, { token: MomTop },';

function chainModules() {
  class MomLeaf { n = 1; }
  class MomMid { constructor(readonly leaf: unknown) {} }
  class MomTop { constructor(readonly mid: unknown) {} }
  return { MomLeaf, MomMid, MomTop };
}

describe('minimal profile: a creator with one caller is one _direct_', () => {
  it('open: three sync singletons, no create_, three _direct_', async () => {
    const emitted = emit(config('open', CHAIN, CHAIN_INJECTIONS));
    expect(creators(emitted.code).map((member) => member.name)).toEqual([]);
    expect(directs(emitted.code).length).toBe(3);
    const modules = chainModules();
    const box = load(emitted, modules);
    const top = box.resolve(modules.MomTop);
    expect(top).toBeInstanceOf(modules.MomTop);
    expect((top as InstanceType<typeof modules.MomTop>).mid).toBeInstanceOf(modules.MomMid);
    expect(box.resolve(modules.MomTop)).toBe(top);
    expect(box.resolve(modules.MomLeaf)).toBe(((top as InstanceType<typeof modules.MomTop>).mid as InstanceType<typeof modules.MomMid>).leaf);
  });

  it('open: async singleton keeps create_, sync neighbour has none', async () => {
    const classes = `
      export class MomSync { n = 1; }
      interface MomLate { n: number }
      const late = useInterface<MomLate>();
    `;
    const injections = `
      { token: MomSync },
      { token: late, useFactory: true, dependencies: [], provider: async () => ({ n: 7 }) },
    `;
    const emitted = emit(config('open', classes, injections));
    const found = creators(emitted.code);
    expect(found.length).toBe(1);
    expect(found[0]?.text).toContain('async () => ({ n: 7 })');
    expect(found.some((member) => member.text.includes('MomSync'))).toBe(false);
    const modules = { MomSync: class MomSync { n = 1; } };
    const box = load(emitted, modules);
    await box.initialize();
    expect(box.resolve(modules.MomSync)).toBeInstanceOf(modules.MomSync);
  });

  it('open: sync transient has no create_, two reads two objects', () => {
    const classes = 'export class MomFresh { n = 1; }';
    const emitted = emit(config('open', classes, "{ token: MomFresh, lifecycle: 'transient' },"));
    expect(creators(emitted.code).map((member) => member.name)).toEqual([]);
    expect(directs(emitted.code).length).toBe(1);
    let built = 0;
    const modules = { MomFresh: class MomFresh { constructor() { built += 1; } } };
    const box = load(emitted, modules);
    const first = box.resolve(modules.MomFresh);
    const second = box.resolve(modules.MomFresh);
    expect(first).toBeInstanceOf(modules.MomFresh);
    expect(second).toBeInstanceOf(modules.MomFresh);
    expect(first).not.toBe(second);
    expect(built).toBe(2);
  });

  it('closed: roots without eager roots leave no create_', () => {
    const emitted = emit(config('closed', CHAIN, CHAIN_INJECTIONS, "optimization: { mode: 'closed', roots: [MomTop] },"));
    expect(creators(emitted.code).map((member) => member.name)).toEqual([]);
    expect(directs(emitted.code).length).toBe(3);
    const modules = chainModules();
    const box = load(emitted, modules);
    const top = box.resolve(modules.MomTop);
    expect(top).toBeInstanceOf(modules.MomTop);
    expect(box.resolve(modules.MomTop)).toBe(top);
  });

  it('closed: eager root keeps create_, its dependency has none', async () => {
    const emitted = emit(config('closed', CHAIN, CHAIN_INJECTIONS, "optimization: { mode: 'closed', roots: [MomTop], eager: [MomTop] },"));
    const found = creators(emitted.code);
    expect(found.length).toBe(1);
    // The one creator builds the eager root: it reads its dependency through `_direct_`, it does not build it.
    expect(found[0]?.text).toContain('new ');
    expect(found[0]?.text).toContain('MomTop');
    expect(directs(emitted.code).length).toBe(3);
    const built = { top: 0 };
    class MomLeaf { n = 1; }
    class MomMid { constructor(readonly leaf: unknown) {} }
    class MomTop { constructor(readonly mid: unknown) { built.top += 1; } }
    const modules = { MomLeaf, MomMid, MomTop };
    const box = load(emitted, modules);
    await box.initialize();
    expect(built.top).toBe(1);
    const top = box.resolve(MomTop);
    expect(top).toBeInstanceOf(MomTop);
    expect(built.top).toBe(1);
  });

  it('open: 1000 classes, no create_, resolve twice same object', () => {
    const count = 1000;
    const ids = Array.from({ length: count }, (_, index) => index);
    const classes = ids.map((index) => `export class MomC${index} { n = ${index}; }`).join('\n');
    const injections = ids.map((index) => `{ token: MomC${index} },`).join('\n');
    const emitted = emit(config('open', classes, injections));
    expect(creators(emitted.code).length).toBe(0);
    expect(directs(emitted.code).length).toBe(count);
    const modules: Record<string, new () => { n: number }> = {};
    for (const index of ids) {
      modules[`MomC${index}`] = class { n = index; };
    }
    const box = load(emitted, modules);
    for (const index of ids) {
      const token = modules[`MomC${index}`]!;
      const first = box.resolve(token);
      expect(first).toBeInstanceOf(token);
      expect(box.resolve(token)).toBe(first);
    }
  }, 120_000);

  it('closed: parent dependency, no create_, resolves', () => {
    const classes = `
      export class MomEngine { n = 1; }
      export class MomChild { engine: MomEngine; constructor(engine: MomEngine) { this.engine = engine; } }
      export const parent = defineBuilderConfig({ name: 'MomParent', injections: [{ token: MomEngine }] });
    `;
    const emitted = emit(config('closed', classes, '{ token: MomChild },', "optimization: { mode: 'closed', roots: [MomChild] },", 'useContainer: parent,'));
    expect(creators(emitted.code).map((member) => member.name)).toEqual([]);
    expect(directs(emitted.code).length).toBe(1);
    class MomEngine { n = 1; }
    class MomChild { constructor(readonly engine: unknown) {} }
    const engine = new MomEngine();
    const parent = { resolve: (token: unknown) => { if (token === MomEngine) return engine; throw Object.assign(new Error('missing'), { name: 'NeoServiceNotFoundError' }); } };
    const box = load(emitted, { MomEngine, MomChild }, { parent });
    const child = box.resolve(MomChild) as MomChild;
    expect(child).toBeInstanceOf(MomChild);
    expect(child.engine).toBe(engine);
  });
});
