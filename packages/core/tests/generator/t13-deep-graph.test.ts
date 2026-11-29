import { beforeAll, describe, expect, it } from 'vitest';
import * as ts from 'typescript';
import { Analyzer } from '../../src/analyzer/Analyzer';
import { DependencyAnalyzer } from '../../src/analyzer/validators/DependencyAnalyzer';
import { CycleValidator } from '../../src/analyzer/validators/CycleValidator';
import { TokenResolverService } from '../../src/analyzer/shared/TokenResolverService';
import type {
  ConfigGraph,
  DependencyGraph,
  DependencyNode,
  InjectionInfo,
  ServiceDefinition,
} from '../../src/analyzer/types';
import { TSContext } from '../../src/TSContext';
import { cycleEdges, cycleGroups, forEachCycle, type CycleMember } from '../../src/generator/cycleSearch';
import { GraphValidator } from '../../src/generator/GraphValidator';
import { createFastProgram, warmLibCache } from '../fastProgram';

const STUB_NAME = '/virtual/t13-stub.ts';
const STUB_TEXT = 'export function defineBuilderConfig<T>(config: T): T { return config; }\n';

let dependencyAnalyzer: DependencyAnalyzer;

beforeAll(() => {
  warmLibCache();
  const options: ts.CompilerOptions = {
    strict: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
  };
  const program = createFastProgram([], options);
  const checker = program.getTypeChecker();
  dependencyAnalyzer = new DependencyAnalyzer(checker, new TokenResolverService(checker));
});

function anchor(): { sourceFile: ts.SourceFile; call: ts.CallExpression } {
  const sourceFile = ts.createSourceFile(
    'synthetic.ts',
    'declare function defineBuilderConfig(config: unknown): unknown;\ndefineBuilderConfig({});\n',
    ts.ScriptTarget.ES2022,
    true,
  );
  let call: ts.CallExpression | undefined;
  const visit = (node: ts.Node): void => {
    if (call) return;
    if (ts.isCallExpression(node)) call = node;
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  if (!call) throw new Error('missing call');
  return { sourceFile, call };
}

function factory(id: string, deps: readonly string[], node: ts.Node): ServiceDefinition {
  return {
    tokenId: id,
    registrationNode: node,
    registrationId: id,
    type: 'factory',
    lifecycle: 'singleton',
    factoryDependencies: deps.map((tokenId) => ({
      tokenId,
      all: false,
      source: tokenId,
      containerId: 'synthetic',
    })),
  };
}

interface Spec {
  id: string;
  deps: readonly string[];
}

/** One factory per spec, registered in the order of the list. */
function graphsOf(specs: readonly Spec[]): { graph: DependencyGraph; config: ConfigGraph } {
  const { sourceFile, call } = anchor();
  const nodes = new Map<string, DependencyNode>();
  const localInjections = new Map<string, InjectionInfo>();
  for (const { id, deps } of specs) {
    const definition = factory(id, deps, call);
    nodes.set(id, { service: definition, dependencies: [...deps] });
    localInjections.set(id, {
      __kind: 'info',
      definition,
      node: call,
      tokenText: id,
      isScoped: false,
      isMulti: false,
    });
  }
  const graph: DependencyGraph = {
    containerId: 'synthetic',
    nodes,
    roots: [],
    sourceFileName: sourceFile.fileName,
  };
  const config: ConfigGraph = {
    containerId: 'synthetic',
    name: 'synthetic',
    type: 'builder',
    sourceFile,
    node: call,
    localInjections,
    duplicates: [],
    extendsRefs: [],
    useContainerRef: null,
  };
  return { graph, config };
}

/** `S0 -> S1 -> ... -> S(size-1)`. `loop` adds the back edge `S(size-1) -> S0`. */
function chainSpecs(size: number, loop: boolean): Spec[] {
  const specs: Spec[] = [];
  for (let index = 0; index < size; index += 1) {
    const deps: string[] = [];
    if (index + 1 < size) deps.push(`S${index + 1}`);
    else if (loop) deps.push('S0');
    specs.push({ id: `S${index}`, deps });
  }
  return specs;
}

function chainGraphs(size: number, loop: boolean): { graph: DependencyGraph; config: ConfigGraph } {
  return graphsOf(chainSpecs(size, loop));
}

/** `size` nodes that need nothing. */
function flatSpecs(size: number): Spec[] {
  return Array.from({ length: size }, (_, index): Spec => ({ id: `F${index}`, deps: [] }));
}

/** One hub and `size - 1` leaves. `out`: the hub needs every leaf. `in`: every leaf needs the hub. */
function starSpecs(size: number, direction: 'out' | 'in'): Spec[] {
  const leaves = Array.from({ length: size - 1 }, (_, index) => `Leaf${index}`);
  const hub: Spec = { id: 'Hub', deps: direction === 'out' ? leaves : [] };
  return [hub, ...leaves.map((id): Spec => ({ id, deps: direction === 'in' ? ['Hub'] : [] }))];
}

/**
 * A chain of diamonds, `size` nodes in all. Join `Tk` needs `Lk` then `Rk`, and both need `Tk+1`.
 * The last join leads to a tail `Z1 .. Zt` of 1 to 3 nodes. `loop` makes the last tail node need `T0`:
 * one back edge closes the chain, from a node that has one way in, so a search reports it once from any start.
 */
function diamondSpecs(size: number, loop: boolean): Spec[] {
  const diamonds = Math.floor((size - 2) / 3);
  const tail = size - (3 * diamonds + 1);
  const specs: Spec[] = [];
  for (let index = 0; index < diamonds; index += 1) {
    specs.push({ id: `T${index}`, deps: [`L${index}`, `R${index}`] });
    specs.push({ id: `L${index}`, deps: [`T${index + 1}`] });
    specs.push({ id: `R${index}`, deps: [`T${index + 1}`] });
  }
  specs.push({ id: `T${diamonds}`, deps: ['Z1'] });
  for (let index = 1; index <= tail; index += 1) {
    specs.push({ id: `Z${index}`, deps: index < tail ? [`Z${index + 1}`] : loop ? ['T0'] : [] });
  }
  return specs;
}

interface Checked {
  thrown: string;
  graphCycles: number;
  analyzerCycles: number;
  graphMessage: string;
  analyzerMessage: string;
  graphFile: string;
  analyzerFile: string;
  graphCodes: string[];
  graphTokenId: string;
  graphStart: number;
  graphText: string;
  analyzerStart: number;
  analyzerText: string;
}

function checkPair(graph: DependencyGraph, config: ConfigGraph): Checked {
  const empty: Checked = {
    thrown: '',
    graphCycles: 0,
    analyzerCycles: 0,
    graphMessage: '',
    analyzerMessage: '',
    graphFile: '',
    analyzerFile: '',
    graphCodes: [],
    graphTokenId: '',
    graphStart: -1,
    graphText: '',
    analyzerStart: -1,
    analyzerText: '',
  };
  try {
    const validated = new GraphValidator().validateAll(graph);
    const graphCycle = validated.errors.find((error) => error.code === 'NEO_CYCLE');
    const analyzed = new CycleValidator(dependencyAnalyzer).validate(config, { allConfigs: new Map() });
    const analyzerCycle = analyzed.find((error) => error.code === 'NEO_CYCLE');
    return {
      thrown: '',
      graphCycles: validated.errors.filter((error) => error.code === 'NEO_CYCLE').length,
      analyzerCycles: analyzed.filter((error) => error.code === 'NEO_CYCLE').length,
      graphMessage: graphCycle?.message ?? '',
      analyzerMessage: analyzerCycle?.message ?? '',
      graphFile: graphCycle?.sourceFile.fileName ?? '',
      analyzerFile: analyzerCycle?.sourceFile.fileName ?? '',
      graphCodes: validated.errors.map((error) => error.code ?? error.type),
      graphTokenId: graphCycle?.tokenId ?? '',
      graphStart: graphCycle?.node.getStart() ?? -1,
      graphText: graphCycle?.node.getText() ?? '',
      analyzerStart: analyzerCycle?.node.getStart() ?? -1,
      analyzerText: analyzerCycle?.node.getText() ?? '',
    };
  } catch (error) {
    const name = error instanceof Error ? error.name : 'Error';
    const message = error instanceof Error ? error.message : String(error);
    return { ...empty, thrown: `${name}: ${message}` };
  }
}

const syntheticCache = new Map<string, Checked>();

function synthetic(size: number, loop: boolean): Checked {
  const key = `${size}:${loop}`;
  const hit = syntheticCache.get(key);
  if (hit) return hit;
  const built = chainGraphs(size, loop);
  const checked = checkPair(built.graph, built.config);
  syntheticCache.set(key, checked);
  return checked;
}

function programOf(fileName: string, source: string): ts.Program {
  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    strict: true,
    noImplicitAny: false,
  };
  const sources = new Map<string, string>([[fileName, source], [STUB_NAME, STUB_TEXT]]);
  const host = ts.createCompilerHost(options);
  const read = host.getSourceFile.bind(host);
  const exists = host.fileExists.bind(host);
  host.getSourceFile = (name, languageVersion, onError, shouldCreateNewSourceFile) => {
    const text = sources.get(name);
    if (text !== undefined) return ts.createSourceFile(name, text, languageVersion, true);
    return read(name, languageVersion, onError, shouldCreateNewSourceFile);
  };
  host.fileExists = (name) => sources.has(name) || exists(name);
  host.resolveModuleNames = (names, containing) => names.map((name) => {
    if (name === '@djodjonx/neosyringe') {
      return { resolvedFileName: STUB_NAME, extension: ts.Extension.Ts, isExternalLibraryImport: false };
    }
    return ts.resolveModuleName(name, containing, options, host).resolvedModule;
  });
  return createFastProgram([fileName], options, host);
}

function chainSource(size: number, loop: boolean): string {
  const classes: string[] = [];
  for (let index = 0; index < size; index += 1) {
    const next = index + 1 < size ? `S${index + 1}` : loop ? 'S0' : '';
    const ctor = next === '' ? '' : `constructor(public d0: ${next}) {}`;
    classes.push(`class S${index} { value = ${index}; ${ctor} }`);
  }
  const injections = Array.from({ length: size }, (_, index) => `{ token: S${index} }`).join(', ');
  return `
    import { defineBuilderConfig } from '@djodjonx/neosyringe';
    ${classes.join('\n    ')}
    export const box = defineBuilderConfig({
      name: 'Deep',
      injections: [${injections}],
    });
  `;
}

interface RealChecked extends Checked {
  analyzerCount: number;
}

const realCache = new Map<string, RealChecked>();

function realChain(size: number, loop: boolean): RealChecked {
  const key = `${size}:${loop}`;
  const hit = realCache.get(key);
  if (hit) return hit;
  const fileName = `/virtual/t13-deep-${size}-${loop ? 'loop' : 'line'}.ts`;
  const failed: RealChecked = {
    thrown: '',
    graphCycles: 0,
    analyzerCycles: 0,
    graphMessage: '',
    analyzerMessage: '',
    graphFile: '',
    analyzerFile: '',
    graphCodes: [],
    graphTokenId: '',
    graphStart: -1,
    graphText: '',
    analyzerStart: -1,
    analyzerText: '',
    analyzerCount: 0,
  };
  try {
    const analyzer = new Analyzer(programOf(fileName, chainSource(size, loop)));
    const graphs = analyzer.extractAll();
    const graph = graphs[0];
    if (!graph) throw new Error('missing graph');
    const validated = new GraphValidator().validateAll(graph);
    const graphCycle = validated.errors.find((error) => error.code === 'NEO_CYCLE');
    const errors = analyzer.extractAllErrors();
    const analyzerCycles = errors.filter((error) => error.code === 'NEO_CYCLE');
    const result: RealChecked = {
      thrown: '',
      graphCycles: validated.errors.filter((error) => error.code === 'NEO_CYCLE').length,
      analyzerCycles: analyzerCycles.length,
      graphMessage: graphCycle?.message ?? '',
      analyzerMessage: analyzerCycles[0]?.message ?? '',
      graphFile: graphCycle?.sourceFile.fileName ?? graph.sourceFileName ?? '',
      analyzerFile: analyzerCycles[0]?.sourceFile.fileName ?? '',
      graphCodes: validated.errors.map((error) => error.code ?? error.type),
      graphTokenId: graphCycle?.tokenId ?? '',
      graphStart: graphCycle?.node.getStart() ?? -1,
      graphText: graphCycle?.node.getText() ?? '',
      analyzerStart: analyzerCycles[0]?.node.getStart() ?? -1,
      analyzerText: analyzerCycles[0]?.node.getText() ?? '',
      analyzerCount: analyzerCycles.length,
    };
    realCache.set(key, result);
    return result;
  } catch (error) {
    const name = error instanceof Error ? error.name : 'Error';
    const message = error instanceof Error ? error.message : String(error);
    const result = { ...failed, thrown: `${name}: ${message}` };
    realCache.set(key, result);
    return result;
  }
}

/** 1-based `line:column` of a node, as the editor shows it. */
function place(node: ts.Node, sourceFile: ts.SourceFile): string {
  const at = sourceFile.getLineAndCharacterOfPosition(node.getStart());
  return `${at.line + 1}:${at.character + 1}`;
}

interface Reported {
  message: string;
  place: string;
  text: string;
  tokenId?: string;
}

/** Both validators on one program, as the plugin runs them. */
function cycleReports(
  fileName: string,
  source: string,
  pick: (graph: DependencyGraph) => boolean = () => true,
): { graph: Reported[]; modular: Reported[] } {
  const analyzer = new Analyzer(programOf(fileName, source));
  const graph = analyzer.extractAll().find(pick);
  if (!graph) throw new Error('missing graph');
  const graphErrors = new GraphValidator().validateAll(graph).errors.filter((error) => error.code === 'NEO_CYCLE');
  const modularErrors = analyzer.extractAllErrors().filter((error) => error.code === 'NEO_CYCLE');
  return {
    graph: graphErrors.map((error) => ({
      message: error.message,
      place: place(error.node, error.sourceFile),
      text: error.node.getText().slice(0, 40),
      tokenId: error.tokenId,
    })),
    modular: modularErrors.map((error) => ({
      message: error.message,
      place: place(error.node, error.sourceFile),
      text: error.node.getText().slice(0, 40),
    })),
  };
}

const ANCHOR_AB = `
      import { defineBuilderConfig } from '@djodjonx/neosyringe';
      class ClassA { constructor(private b: ClassB) {} }
      class ClassB { constructor(private a: ClassA) {} }
      export const box = defineBuilderConfig({
        name: 'ClassCycle',
        injections: [{ token: ClassA }, { token: ClassB }],
      });
    `;

const ANCHOR_ABC = `
      import { defineBuilderConfig } from '@djodjonx/neosyringe';
      class A { constructor(private b: B) {} }
      class B { constructor(private c: C) {} }
      class C { constructor(private a: A, private b: B) {} }
      export const box = defineBuilderConfig({
        name: 'Tri',
        injections: [{ token: A }, { token: B }, { token: C }],
      });
    `;

const MULTI_BACK = `
      import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
      interface CycleA { seen: number }
      interface CycleM { n: number }
      const cycleA = useInterface<CycleA>();
      const cycleM = useInterface<CycleM>();
      export const box = defineBuilderConfig({
        name: 'MultiBack',
        injections: [
          { token: cycleA, useFactory: true, dependencies: [{ all: cycleM }], provider: (ctx) => ({ seen: ctx.resolveAll(cycleM).length }) },
          { token: cycleM, useFactory: true, multi: true, dependencies: [cycleA], provider: () => ({ n: 1 }) },
          { token: cycleM, useFactory: true, multi: true, dependencies: [cycleA], provider: () => ({ n: 2 }) },
        ],
      });
    `;

const MULTI_SELF = `
      import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
      interface Plug { n: number }
      const plug = useInterface<Plug>();
      export const box = defineBuilderConfig({
        name: 'MultiSelf',
        injections: [
          { token: plug, useFactory: true, multi: true, dependencies: [plug], provider: () => ({ n: 1 }) },
          { token: plug, useFactory: true, multi: true, dependencies: [plug], provider: () => ({ n: 2 }) },
          { token: plug, useFactory: true, multi: true, dependencies: [], provider: () => ({ n: 3 }) },
        ],
      });
    `;

/** A child that re-registers a parent token with `scoped: true`, in a cycle: a -> b -> a. The parent provides `a` too. */
const SCOPED_OVERRIDE = `
      import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
      interface Ia { n: number }
      interface Ib { n: number }
      const a = useInterface<Ia>();
      const b = useInterface<Ib>();
      const parent = defineBuilderConfig({
        name: 'Parent',
        injections: [{ token: a, useFactory: true, dependencies: [], provider: () => ({ n: 1 }) }],
      });
      export const child = defineBuilderConfig({
        name: 'Child',
        useContainer: parent,
        injections: [
          { token: a, scoped: true, useFactory: true, dependencies: [b], provider: (ctx) => ctx.resolve(b) },
          { token: b, useFactory: true, dependencies: [a], provider: (ctx) => ctx.resolve(a) },
        ],
      });
    `;

/**
 * A group that mixes local sources and multi sources. Token level edges:
 * L1 -> M (both contributions), M0 -> L2, M1 -> L1, L2 -> L1 and L2 -> M.
 * `multiFirst` registers the multi contributions before the two locals.
 */
function mixedSource(multiFirst: boolean): string {
  const l1 = '{ token: l1, useFactory: true, dependencies: [{ all: m }], provider: () => ({ n: 1 }) }';
  const l2 = '{ token: l2, useFactory: true, dependencies: [l1, { all: m }], provider: () => ({ n: 2 }) }';
  const m0 = '{ token: m, useFactory: true, multi: true, dependencies: [l2], provider: () => ({ n: 3 }) }';
  const m1 = '{ token: m, useFactory: true, multi: true, dependencies: [l1], provider: () => ({ n: 4 }) }';
  const entries = multiFirst ? [m0, m1, l1, l2] : [l1, l2, m0, m1];
  return `
      import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
      interface Mix1 { n: number }
      interface Mix2 { n: number }
      interface MixM { n: number }
      const l1 = useInterface<Mix1>();
      const l2 = useInterface<Mix2>();
      const m = useInterface<MixM>();
      export const box = defineBuilderConfig({
        name: 'Mixed',
        injections: [
          ${entries.join(',\n          ')},
        ],
      });
    `;
}

const TWO_MULTI = `
      import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
      interface Left { n: number }
      interface Right { n: number }
      const left = useInterface<Left>();
      const right = useInterface<Right>();
      export const box = defineBuilderConfig({
        name: 'TwoMulti',
        injections: [
          { token: left, useFactory: true, multi: true, dependencies: [{ all: right }], provider: () => ({ n: 1 }) },
          { token: left, useFactory: true, multi: true, dependencies: [], provider: () => ({ n: 2 }) },
          { token: right, useFactory: true, multi: true, dependencies: [{ all: left }], provider: () => ({ n: 3 }) },
          { token: right, useFactory: true, multi: true, dependencies: [{ all: left }], provider: () => ({ n: 4 }) },
        ],
      });
    `;

function idSet(messages: readonly string[]): string[] {
  return messages.map((message) => {
    const path = message.split('detected: ')[1] ?? '';
    return [...new Set(path.split(' -> ').map((part) => part.trim()).filter((part) => part.length > 0))].sort().join(',');
  }).sort();
}

function corpusSource(kind: 'class' | 'factory' | 'all'): string {
  if (kind === 'class') {
    return `
      import { defineBuilderConfig } from '@djodjonx/neosyringe';
      class ClassA { constructor(private b: ClassB) {} }
      class ClassB { constructor(private a: ClassA) {} }
      export const box = defineBuilderConfig({
        name: 'ClassCycle',
        injections: [{ token: ClassA }, { token: ClassB }],
      });
    `;
  }
  if (kind === 'factory') {
    return `
      import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
      interface FacA { n: number }
      interface FacB { n: number }
      const facA = useInterface<FacA>();
      const facB = useInterface<FacB>();
      export const box = defineBuilderConfig({
        name: 'FactoryCycle',
        injections: [
          { token: facA, useFactory: true, dependencies: [facB], provider: (ctx) => ctx.resolve(facB) },
          { token: facB, useFactory: true, dependencies: [facA], provider: (ctx) => ctx.resolve(facA) },
        ],
      });
    `;
  }
  return `
    import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
    interface AllHost { n: number }
    interface AllItem { n: number }
    const allHost = useInterface<AllHost>();
    const allItem = useInterface<AllItem>();
    export const box = defineBuilderConfig({
      name: 'AllCycle',
      injections: [
        { token: allHost, useFactory: true, dependencies: [{ all: allItem }], provider: (ctx) => ctx.resolveAll(allItem) },
        { token: allItem, useFactory: true, multi: true, dependencies: [allHost], provider: () => ({ n: 1 }) },
      ],
    });
  `;
}

function corpusIds(kind: 'class' | 'factory' | 'all'): { graph: string[]; modular: string[] } {
  const fileName = `/virtual/t13-${kind}.ts`;
  const analyzer = new Analyzer(programOf(fileName, corpusSource(kind)));
  const graph = analyzer.extractAll()[0];
  if (!graph) throw new Error(`missing ${kind} graph`);
  const validated = new GraphValidator().validateAll(graph);
  const modular = analyzer.extractAllErrors().filter((error) => error.code === 'NEO_CYCLE');
  return {
    graph: idSet(validated.errors.filter((error) => error.code === 'NEO_CYCLE').map((error) => error.message)),
    modular: idSet(modular.map((error) => error.message)),
  };
}

describe('t13 deep graph', () => {
  it('P20 chain 5000 and 50000 has no cycle', () => {
    const real = realChain(5000, false);
    expect(real.thrown).toBe('');
    expect(real.graphCycles).toBe(0);
    expect(real.analyzerCycles).toBe(0);
    const wide = synthetic(50000, false);
    expect(wide.thrown).toBe('');
    expect(wide.graphCycles).toBe(0);
    expect(wide.analyzerCycles).toBe(0);
  }, 180_000);

  it('P21 final back-edge is one cycle', () => {
    const ring = (size: number): string => {
      const names = Array.from({ length: size }, (_, index) => `S${index}`);
      return `Circular dependency detected: ${[...names, 'S0'].join(' -> ')}`;
    };
    const real = realChain(5000, true);
    expect(real.thrown).toBe('');
    expect(real.graphCycles).toBe(1);
    expect(real.analyzerCycles).toBe(1);
    expect(real.graphMessage).toBe(ring(5000));
    expect(real.analyzerMessage).toBe(ring(5000));
    expect(real.graphFile).toContain('deep-5000-loop.ts');
    expect(real.analyzerFile).toContain('deep-5000-loop.ts');
    // The anchor is the back-edge source S4999, not the start of the ring.
    const source = chainSource(5000, true);
    const anchorText = '{ token: S4999 }';
    expect(real.graphText).toBe(anchorText);
    expect(real.analyzerText).toBe(anchorText);
    expect(real.graphStart).toBe(source.lastIndexOf(anchorText));
    expect(real.analyzerStart).toBe(source.lastIndexOf(anchorText));
    expect(real.graphTokenId).toMatch(/^S4999_[0-9a-f]+$/);
    const wide = synthetic(50000, true);
    expect(wide.thrown).toBe('');
    expect(wide.graphCycles).toBe(1);
    expect(wide.analyzerCycles).toBe(1);
    expect(wide.graphMessage).toBe(ring(50000));
    expect(wide.analyzerMessage).toBe(ring(50000));
    expect(wide.graphTokenId).toBe('S49999');
    expect(wide.graphFile).toContain('synthetic.ts');
    expect(wide.analyzerFile).toContain('synthetic.ts');
  }, 180_000);

  it('P22 GraphValidator 5000 and 50000 with and without the back-edge', () => {
    expect(realChain(5000, false).thrown).toBe('');
    expect(realChain(5000, false).graphCycles).toBe(0);
    expect(realChain(5000, true).thrown).toBe('');
    expect(realChain(5000, true).graphCycles).toBe(1);
    expect(synthetic(50000, false).thrown).toBe('');
    expect(synthetic(50000, false).graphCycles).toBe(0);
    expect(synthetic(50000, true).thrown).toBe('');
    expect(synthetic(50000, true).graphCycles).toBe(1);
  }, 180_000);

  it('P33 star and diamond graphs of 1000, 5000, 10000 and 50000 nodes validate with no RangeError in both registration orders', () => {
    const sizes = [1000, 5000, 10000, 50000];
    const orders = [
      { name: 'registered first to last', order: (specs: Spec[]): Spec[] => specs },
      { name: 'registered last to first', order: (specs: Spec[]): Spec[] => [...specs].reverse() },
    ];
    const valid = [
      { shape: 'star, hub needs every leaf', specs: (size: number): Spec[] => starSpecs(size, 'out') },
      { shape: 'star, every leaf needs the hub', specs: (size: number): Spec[] => starSpecs(size, 'in') },
      { shape: 'diamond chain', specs: (size: number): Spec[] => diamondSpecs(size, false) },
    ];
    for (const size of sizes) {
      for (const { name, order } of orders) {
        for (const { shape, specs } of valid) {
          const label = `${shape}, ${size} nodes, ${name}`;
          const built = graphsOf(order(specs(size)));
          expect(built.graph.nodes.size, label).toBe(size);
          const checked = checkPair(built.graph, built.config);
          expect(checked.thrown, label).toBe('');
          expect(checked.graphCodes, label).toEqual([]);
          expect(checked.analyzerCycles, label).toBe(0);
        }

        // One back edge closes the diamond chain. Each validator reports it once, with one ring that
        // names every node of the cycle once: T0 .. Td, L0 .. Ld-1 and the tail Z1 .. Zt.
        const label = `diamond chain closed by a back edge, ${size} nodes, ${name}`;
        const diamonds = Math.floor((size - 2) / 3);
        const tail = size - (3 * diamonds + 1);
        const ring = 2 * diamonds + 1 + tail;
        const built = graphsOf(order(diamondSpecs(size, true)));
        expect(built.graph.nodes.size, label).toBe(size);
        const checked = checkPair(built.graph, built.config);
        expect(checked.thrown, label).toBe('');
        expect(checked.graphCycles, label).toBe(1);
        expect(checked.analyzerCycles, label).toBe(1);
        expect(checked.analyzerMessage, label).toBe(checked.graphMessage);
        const names = checked.graphMessage.replace('Circular dependency detected: ', '').split(' -> ');
        expect(names.length, label).toBe(ring + 1);
        expect(names[0], label).toBe(names[names.length - 1]);
        const members = new Set(names);
        expect(members.size, label).toBe(ring);
        expect([...members].filter((id) => id.startsWith('T')).length, label).toBe(diamonds + 1);
        expect([...members].filter((id) => id.startsWith('L')).length, label).toBe(diamonds);
        expect([...members].filter((id) => id.startsWith('R')).length, label).toBe(0);
        expect([...members].filter((id) => id.startsWith('Z')).length, label).toBe(tail);
        expect(members.has(checked.graphTokenId), label).toBe(true);
      }
    }
  }, 180_000);

  it('P34 flat and chain graphs of 1000, 5000, 10000 and 50000 nodes validate with no RangeError in both registration orders, and the chain closed by a back edge is one cycle', () => {
    const sizes = [1000, 5000, 10000, 50000];
    const orders = [
      { name: 'registered first to last', order: (specs: Spec[]): Spec[] => specs },
      { name: 'registered last to first', order: (specs: Spec[]): Spec[] => [...specs].reverse() },
    ];
    for (const size of sizes) {
      for (const { name, order } of orders) {
        for (const { shape, specs } of [
          { shape: 'flat graph, no edge', specs: flatSpecs(size) },
          { shape: 'chain', specs: chainSpecs(size, false) },
        ]) {
          const label = `${shape}, ${size} nodes, ${name}`;
          const built = graphsOf(order(specs));
          expect(built.graph.nodes.size, label).toBe(size);
          const checked = checkPair(built.graph, built.config);
          expect(checked.thrown, label).toBe('');
          expect(checked.graphCodes, label).toEqual([]);
          expect(checked.analyzerCycles, label).toBe(0);
        }

        // The back edge S(size-1) -> S0 closes the chain: one cycle through every node, whichever node the search starts from.
        const label = `chain closed by a back edge, ${size} nodes, ${name}`;
        const built = graphsOf(order(chainSpecs(size, true)));
        expect(built.graph.nodes.size, label).toBe(size);
        const checked = checkPair(built.graph, built.config);
        expect(checked.thrown, label).toBe('');
        expect(checked.graphCycles, label).toBe(1);
        expect(checked.analyzerCycles, label).toBe(1);
        expect(checked.analyzerMessage, label).toBe(checked.graphMessage);
        const names = checked.graphMessage.replace('Circular dependency detected: ', '').split(' -> ');
        expect(names.length, label).toBe(size + 1);
        expect(names[0], label).toBe(names[names.length - 1]);
        expect(new Set(names).size, label).toBe(size);
        // The anchor is the source of the edge that closes the ring from the node the search started on: a node of the ring.
        expect(new Set(names).has(checked.graphTokenId), label).toBe(true);
      }
    }
  }, 180_000);

  it('P23 A to multi M to A', () => {
    const fileName = '/virtual/t13-anchor-multiAM.ts';
    const analyzer = new Analyzer(programOf(fileName, MULTI_BACK));
    const graph = analyzer.extractAll()[0];
    if (!graph) throw new Error('missing multi graph');
    const multi = [...(graph.multiNodes?.values() ?? [])][0]?.[0];
    const tokenId = multi?.service.tokenId ?? '';
    expect(multi?.service.registrationId).toBeTruthy();
    expect(multi?.service.registrationId).not.toBe(tokenId);

    // Both validators report per registration: one error on each M contribution that closes the cycle.
    const message = 'Circular dependency detected: CycleA -> CycleM -> CycleA';
    const reports = cycleReports(fileName, MULTI_BACK);
    const expected = [
      { message, place: '11:11', text: '{ token: cycleM, useFactory: true, multi' },
      { message, place: '12:11', text: '{ token: cycleM, useFactory: true, multi' },
    ];
    expect(reports.modular).toEqual(expected);
    expect(reports.graph.map(({ message: m, place: p, text }) => ({ message: m, place: p, text }))).toEqual(expected);
    expect(reports.graph.map((report) => report.place)).toEqual(reports.modular.map((report) => report.place));
    for (const report of reports.graph) expect(report.tokenId).toMatch(/^CycleM_[0-9a-f]+$/);

  });

  it('P2 a multi token that needs itself reports only the contributions in a cycle', () => {
    // 3 contributions, the third outside the cycle: it is not in a cycle, so neither validator reports it.
    const selfName = '/virtual/t13-anchor-multiSelf3.ts';
    const self = cycleReports(selfName, MULTI_SELF);
    const selfMessage = 'Circular dependency detected: Plug -> Plug';
    const selfText = '{ token: plug, useFactory: true, multi: ';
    const selfExpected = [
      { message: selfMessage, place: '8:11', text: selfText },
      { message: selfMessage, place: '9:11', text: selfText },
    ];
    expect(self.modular).toEqual(selfExpected);
    expect(self.graph.map((report) => ({ message: report.message, place: report.place, text: report.text }))).toEqual(selfExpected);
  });

  it('P3 both validators report the same places on more shapes', () => {
    const shapes: Record<string, string> = {
      twoCycles: `
      import { defineBuilderConfig } from '@djodjonx/neosyringe';
      class P { constructor(private q: Q) {} }
      class Q { constructor(private p: P) {} }
      class R { constructor(private s: S) {} }
      class S { constructor(private r: R) {} }
      export const box = defineBuilderConfig({ name: 'Two', injections: [{ token: P }, { token: Q }, { token: R }, { token: S }] });
    `,
      twoMulti: TWO_MULTI,
      selfLoop: `
      import { defineBuilderConfig } from '@djodjonx/neosyringe';
      class Loop { constructor(private again: Loop) {} }
      class Fine {}
      export const box = defineBuilderConfig({ name: 'Self', injections: [{ token: Loop }, { token: Fine }] });
    `,
    };
    const counts: Record<string, number> = {};
    for (const [name, source] of Object.entries(shapes)) {
      const reports = cycleReports(`/virtual/t13-parity-${name}.ts`, source);
      expect(reports.graph.map((report) => `${report.place} ${report.message}`), name)
        .toEqual(reports.modular.map((report) => `${report.place} ${report.message}`));
      counts[name] = reports.modular.length;
    }
    expect(counts.twoCycles).toBe(2);
    expect(counts.selfLoop).toBe(1);
  });

  it('P4 a scoped re-registration of a parent token in a cycle is reported by both validators', () => {
    const reports = cycleReports('/virtual/t13-scoped-override.ts', SCOPED_OVERRIDE, (graph) => graph.parentProvidedTokens?.size === 1);
    expect(reports.modular.map((report) => `${report.place} ${report.message}`)).toEqual(['16:11 Circular dependency detected: Ia -> Ib -> Ia']);
    expect(reports.graph.map((report) => `${report.place} ${report.message}`))
      .toEqual(reports.modular.map((report) => `${report.place} ${report.message}`));
  });

  it('P5 two multi tokens that need each other report each contribution that closes a cycle', () => {
    const reports = cycleReports('/virtual/t13-parity-twoMulti-exact.ts', TWO_MULTI);
    expect(reports.modular.map((report) => `${report.place} ${report.message}`)).toEqual([
      '12:11 Circular dependency detected: Left -> Right -> Left',
      '13:11 Circular dependency detected: Left -> Right -> Left',
    ]);
    expect(reports.graph.map((report) => `${report.place} ${report.message}`))
      .toEqual(reports.modular.map((report) => `${report.place} ${report.message}`));
  });

  it('P6 a group of local and multi sources reports the same places in both registration orders', () => {
    const edges = new Map<string, readonly string[]>([
      ['Mix1', ['MixM']],
      ['MixM', ['Mix2', 'Mix1']],
      ['Mix2', ['Mix1', 'MixM']],
    ]);
    const expected = new Map<boolean, string[]>([
      [false, [
        '15:11 Circular dependency detected: Mix1 -> MixM -> Mix2 -> MixM -> Mix1',
        '13:11 Circular dependency detected: MixM -> Mix2 -> MixM',
      ]],
      [true, [
        '13:11 Circular dependency detected: Mix1 -> MixM -> Mix2 -> MixM -> Mix1',
        '15:11 Circular dependency detected: MixM -> Mix2 -> MixM',
      ]],
    ]);
    for (const multiFirst of [false, true]) {
      const reports = cycleReports(`/virtual/t13-mixed-${multiFirst}.ts`, mixedSource(multiFirst));
      const render = (list: Reported[]): string[] => list.map((report) => `${report.place} ${report.message}`);
      expect(render(reports.modular), `multiFirst=${multiFirst}`).toEqual(expected.get(multiFirst));
      expect(render(reports.graph), `multiFirst=${multiFirst}`).toEqual(render(reports.modular));
      // Every reported path is a real cycle: it closes on its start and each step is a declared edge.
      for (const report of reports.modular) {
        const names = report.message.split('detected: ')[1]?.split(' -> ') ?? [];
        expect(names[0]).toBe(names[names.length - 1]);
        for (let index = 0; index + 1 < names.length; index += 1) {
          expect(edges.get(names[index] ?? '')).toContain(names[index + 1]);
        }
      }
    }
  });

  it('W5 GraphValidator anchors a cycle on the back-edge source', () => {
    // Values measured on 1934d9c: node, position and tokenId of the last node of the path.
    // A tokenId hashes the file path relative to the project root (declarationOrigin), and the root
    // falls back to process.cwd(). The root is pinned so the hashes do not depend on the checkout depth.
    const [ab, abc] = TSContext.runWithProjectRoot('/virtual', () => [
      cycleReports('/virtual/t13-anchor-ab.ts', ANCHOR_AB),
      cycleReports('/virtual/t13-anchor-abc.ts', ANCHOR_ABC),
    ]);
    expect(ab?.graph).toEqual([
      {
        message: 'Circular dependency detected: ClassA -> ClassB -> ClassA',
        place: '7:41',
        text: '{ token: ClassB }',
        tokenId: 'ClassB_4f284aa5',
      },
    ]);
    expect(abc?.graph).toEqual([
      { message: 'Circular dependency detected: A -> B -> C -> A', place: '8:50', text: '{ token: C }', tokenId: 'C_5736a453' },
      { message: 'Circular dependency detected: B -> C -> B', place: '8:50', text: '{ token: C }', tokenId: 'C_5736a453' },
    ]);
  });

  it('W6 CycleValidator anchors a cycle on the back-edge source', () => {
    // Values measured on 1934d9c. Same programs as W5. AnalysisError has no tokenId.
    const ab = cycleReports('/virtual/t13-anchor-ab.ts', ANCHOR_AB);
    expect(ab.modular).toEqual([
      { message: 'Circular dependency detected: ClassA -> ClassB -> ClassA', place: '7:41', text: '{ token: ClassB }' },
    ]);
    const abc = cycleReports('/virtual/t13-anchor-abc.ts', ANCHOR_ABC);
    expect(abc.modular).toEqual([
      { message: 'Circular dependency detected: A -> B -> C -> A', place: '8:50', text: '{ token: C }' },
      { message: 'Circular dependency detected: B -> C -> B', place: '8:50', text: '{ token: C }' },
    ]);
  });

  it('P24 5000 ring through the analyzer', () => {
    const real = realChain(5000, true);
    expect(real.thrown).toBe('');
    expect(real.analyzerCount).toBe(1);
    expect(real.analyzerMessage.startsWith('Circular dependency detected:')).toBe(true);
  }, 180_000);

  it('P25 missing target is not a node', () => {
    const { sourceFile, call } = anchor();
    // Two members need the same missing token. A node made from it would close
    // Missing -> Wants -> Missing on a real member, so it must not exist.
    const nodes = new Map<string, DependencyNode>();
    const localInjections = new Map<string, InjectionInfo>();
    for (const id of ['Needs', 'Wants']) {
      const definition = factory(id, ['Missing'], call);
      nodes.set(id, { service: definition, dependencies: ['Missing'] });
      localInjections.set(id, {
        __kind: 'info',
        definition,
        node: call,
        tokenText: id,
        isScoped: false,
        isMulti: false,
      });
    }
    const graph: DependencyGraph = {
      containerId: 'synthetic',
      nodes,
      roots: [],
      sourceFileName: sourceFile.fileName,
    };
    const config: ConfigGraph = {
      containerId: 'synthetic',
      name: 'synthetic',
      type: 'builder',
      sourceFile,
      node: call,
      localInjections,
      duplicates: [],
      extendsRefs: [],
      useContainerRef: null,
    };
    const checked = checkPair(graph, config);
    expect(checked.thrown).toBe('');
    expect(checked.graphCycles).toBe(0);
    expect(checked.analyzerCycles).toBe(0);
    expect(checked.graphCodes).toEqual(['NEO_MISSING_PROVIDER', 'NEO_MISSING_PROVIDER']);
    expect(checked.graphMessage).not.toContain('Missing');
  });

  it('W4 a repeated dependency is one edge per contribution, in registration order', () => {
    const count = 400;
    const members: CycleMember[] = [
      { id: 'host', tokenId: 'Host', dependencies: ['Item', 'Other', 'Item'] },
      { id: 'again', tokenId: 'Host', dependencies: ['Item'] },
    ];
    for (let index = 0; index < count; index += 1) {
      members.push({ id: `item-${index}`, tokenId: 'Item', dependencies: [] });
    }
    members.push({ id: 'other-0', tokenId: 'Other', dependencies: [] });
    const edges = cycleEdges(members);
    const items = Array.from({ length: count }, (_, index) => `item-${index}`);
    expect(edges.get('host')).toEqual([...items, 'other-0']);
    expect(edges.get('again')).toEqual(items);
  });

  it('P32 both validators report the same cycles', () => {
    for (const kind of ['class', 'factory', 'all'] as const) {
      const ids = corpusIds(kind);
      expect(ids.graph, kind).toEqual(ids.modular);
      expect(ids.graph, kind).not.toEqual([]);
    }
  });

  it('P35 cycleGroups visits at most one log factor of tokens per back edge on one multi', () => {
    for (const count of [200, 400]) {
      const members: CycleMember[] = [];
      for (let index = 0; index < count; index += 1) {
        members.push({ id: `m${index}`, tokenId: 'Multi', dependencies: ['Multi'] });
      }
      const edges = cycleEdges(members);
      let backEdges = 0;
      let maxLength = 0;
      forEachCycle(edges, (path, start) => {
        backEdges += 1;
        const length = path.length - start;
        if (length > maxLength) maxLength = length;
      });
      if (backEdges === 0 || maxLength < 2) throw new Error(`one-multi N=${count} produced no cycle`);
      let visits = 0;
      cycleGroups(edges, () => {
        visits += 1;
        return 'Multi';
      }, new Set(['Multi']));
      expect(visits, `N=${count}`).toBeLessThanOrEqual(backEdges * Math.log2(maxLength));
    }
  });

  it('P36 cycle groups match the set rebuilt on every back edge', () => {
    const twoCycles = `
      import { defineBuilderConfig } from '@djodjonx/neosyringe';
      class P { constructor(private q: Q) {} }
      class Q { constructor(private p: P) {} }
      class R { constructor(private s: S) {} }
      class S { constructor(private r: R) {} }
      export const box = defineBuilderConfig({ name: 'Two', injections: [{ token: P }, { token: Q }, { token: R }, { token: S }] });
    `;
    const selfLoop = `
      import { defineBuilderConfig } from '@djodjonx/neosyringe';
      class Loop { constructor(private again: Loop) {} }
      class Fine {}
      export const box = defineBuilderConfig({ name: 'Self', injections: [{ token: Loop }, { token: Fine }] });
    `;
    const cases: Array<[string, string, ((graph: DependencyGraph) => boolean) | undefined]> = [
      ['twoCycles', twoCycles, undefined],
      ['twoMulti', TWO_MULTI, undefined],
      ['selfLoop', selfLoop, undefined],
      ['scoped', SCOPED_OVERRIDE, (graph) => graph.parentProvidedTokens?.size === 1],
      ['multiBack', MULTI_BACK, undefined],
      ['mixed-false', mixedSource(false), undefined],
      ['mixed-true', mixedSource(true), undefined],
    ];
    for (const [name, source, pick] of cases) {
      const input = cycleInput(`/virtual/t13-p36-${name}.ts`, source, pick);
      const legacy = cycleGroupsLegacy(input.edges, input.tokenOf, input.multiTokens);
      const next = cycleGroups(input.edges, input.tokenOf, input.multiTokens);
      expect(next, name).toEqual(legacy);
    }
  });
});

/** The registration edges cycleGroups sees, built the same way as GraphValidator. */
function cycleInput(
  fileName: string,
  source: string,
  pick: ((graph: DependencyGraph) => boolean) | undefined,
): { edges: Map<string, readonly string[]>; tokenOf: (id: string) => string; multiTokens: Set<string> } {
  const graph = new Analyzer(programOf(fileName, source)).extractAll().find(pick ?? (() => true));
  if (!graph) throw new Error(`missing graph ${fileName}`);
  const located = new Map<string, string>();
  const members: CycleMember[] = [];
  const multiTokens = new Set<string>();
  const add = (tokenId: string, node: DependencyNode, multiIndex?: number): void => {
    const stamped = node.service.registrationId;
    const id = stamped && stamped.length > 0
      ? stamped
      : multiIndex === undefined ? tokenId : `multi:${tokenId}:${multiIndex}`;
    members.push({ id, tokenId, dependencies: node.dependencies });
    located.set(id, tokenId);
    if (multiIndex !== undefined) multiTokens.add(tokenId);
  };
  for (const [tokenId, node] of graph.nodes) add(tokenId, node);
  if (graph.multiNodes) {
    for (const [tokenId, nodes] of graph.multiNodes) nodes.forEach((node, index) => add(tokenId, node, index));
  }
  return { edges: cycleEdges(members), tokenOf: (id) => located.get(id) ?? id, multiTokens };
}

/**
 * The previous cycleGroups: a Set and a sort on every back edge.
 * P36 keeps it so a cheaper key still reports the same groups.
 */
function cycleGroupsLegacy(
  graph: ReadonlyMap<string, readonly string[]>,
  tokenOf: (id: string) => string,
  multiTokens: ReadonlySet<string>,
): { reports: { ids: string[] }[]; groups: { first: readonly string[]; contributions: readonly string[] }[] } {
  const groups = new Map<string, { first: string[]; single: boolean; sources: Map<string, string[] | undefined> }>();
  forEachCycle(graph, (path, start) => {
    const tokens = new Set<string>();
    for (let index = start; index < path.length; index += 1) tokens.add(tokenOf(path[index] as string));
    const sorted = [...tokens].sort();
    const key = sorted.join('\0');
    let group = groups.get(key);
    const created = group === undefined;
    if (!group) {
      group = {
        first: path.slice(start).concat(path[start] as string),
        single: sorted.length === 1 && multiTokens.has(sorted[0] as string),
        sources: new Map(),
      };
      groups.set(key, group);
    }
    const source = path[path.length - 1] as string;
    if (!multiTokens.has(tokenOf(source)) || group.sources.has(source)) return;
    group.sources.set(source, group.single ? undefined : created ? group.first : path.slice(start).concat(path[start] as string));
  });
  const reports: { ids: string[] }[] = [];
  const kept: { first: readonly string[]; contributions: readonly string[] }[] = [];
  for (const group of groups.values()) {
    kept.push({ first: group.first, contributions: [...group.sources.keys()] });
    if (group.sources.size === 0) {
      reports.push({ ids: [...group.first] });
      continue;
    }
    for (const [id, copy] of group.sources) reports.push({ ids: copy ? [...copy] : [id, id] });
  }
  return { reports, groups: kept };
}
