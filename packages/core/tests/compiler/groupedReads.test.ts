import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { NodeRef, ProgramView } from '../../src/compiler';
import { Analyzer } from '../../src/analyzer/index';
import { planFileTransform, type FilePlan } from '../../src/app/planFileTransform';
import type { NativeProgram } from '../../src/bindings/typescript-native';
import { createNativeBinding } from '../../src/bindings/typescript-native';
import { loadNative, mkdtempProject, releaseProjects, writeProject } from '../compilerSession/open';
import { analysisContext } from '../helpers/analysisContext';
import { createVirtualProgram } from '../helpers/createVirtualProgram';
import { walk } from './observe';

// Acceptance line -> test:
// A1 native aliasedSymbol, typeFromTypeNode and typeArgumentsOf keep their answer per handle
// A2 native propertyOf keeps its answer per type and name, a missing name included
// A3 native analysis reads each type node and type reference once per distinct handle
// A4 native analysis requests do not grow with the registrations
// A5 markerFacts requests do not grow with the calls of a file; two unsupported markers throw for the first; a file with no call

afterEach(() => releaseProjects());

const COUNTED = ['getSymbolAtLocation', 'getTypeAtLocation', 'getTypeOfSymbol'] as const;
type Counted = (typeof COUNTED)[number];
type Counts = Record<Counted, number>;

/** The single reads the view keeps by handle: counted apart from `counts`, with the handle each call received. */
const KEPT = ['getAliasedSymbol', 'getTypeFromTypeNode', 'getTypeArguments'] as const;
type KeptRead = (typeof KEPT)[number];

const NEO = "import { defineBuilderConfig } from '@djodjonx/neosyringe';";

interface Opened {
  readonly view: ReturnType<ReturnType<typeof createNativeBinding>['viewOf']>;
  readonly counts: Counts;
  /** The arguments of each counted call, in call order. */
  readonly sent: Record<Counted, unknown[][]>;
  /** The handle each call of the kept single reads received, in call order. */
  readonly handles: Record<KeptRead, unknown[]>;
  /** The requests of the client to the compiler process, by method name (`getPropertyOfType` is one). */
  readonly requests: Record<string, number>;
  readonly root: string;
  readonly file: string;
  close(): void;
}

/**
 * Opens `text` as the one file of a project on the disk, on a native program whose checker counts its calls. An array call is one
 * call: it is one request to the compiler process. The program is wrapped before `viewOf`, so the view reads the counting checker.
 */
async function openCounted(text: string): Promise<Opened> {
  const compiler = await loadNative();
  const sync = await import('typescript-native/sync');
  const ast = await import('typescript-native/ast');
  const is = await import('typescript-native/ast/is');
  const fs = await import('typescript-native/fs');
  const root = mkdtempProject();
  writeProject({ 'main.ts': text }, root);
  expect(typeof compiler.readProject, 'the native binding reads a tsconfig').toBe('function');
  const api = new sync.API({ cwd: root });
  const snapshot = api.createSnapshot({ openProjects: [`${root}/tsconfig.json`] });
  const counts: Counts = { getSymbolAtLocation: 0, getTypeAtLocation: 0, getTypeOfSymbol: 0 };
  const sent: Record<Counted, unknown[][]> = { getSymbolAtLocation: [], getTypeAtLocation: [], getTypeOfSymbol: [] };
  const handles: Record<KeptRead, unknown[]> = { getAliasedSymbol: [], getTypeFromTypeNode: [], getTypeArguments: [] };
  const requests: Record<string, number> = {};
  const client = (api as unknown as { client: { apiRequest: (method: string, params: unknown) => unknown } }).client;
  const apiRequest = client.apiRequest;
  client.apiRequest = function (this: unknown, method: string, params: unknown) {
    requests[method] = (requests[method] ?? 0) + 1;
    return apiRequest.call(client, method, params);
  };
  try {
    const project = snapshot.getProjects()[0];
    if (project === undefined) throw new Error('the project did not open');
    const program = project.program as unknown as NativeProgram;
    const checker = new Proxy(program.getProject().checker, {
      get(target, name, receiver) {
        const member: unknown = Reflect.get(target, name, receiver);
        if (typeof member === 'function' && KEPT.includes(name as KeptRead)) {
          return (...args: unknown[]) => {
            handles[name as KeptRead].push(args[0]);
            return (member as (...rest: unknown[]) => unknown).apply(target, args);
          };
        }
        if (typeof member !== 'function' || !COUNTED.includes(name as Counted)) return member;
        return (...args: unknown[]) => {
          counts[name as Counted] += 1;
          sent[name as Counted].push(args);
          return (member as (...rest: unknown[]) => unknown).apply(target, args);
        };
      },
    });
    const counting = new Proxy(program, {
      get(target, name, receiver) {
        if (name === 'getProject') return () => ({ checker });
        const member: unknown = Reflect.get(target, name, receiver);
        return typeof member === 'function' ? (member as (...rest: unknown[]) => unknown).bind(target) : member;
      },
    });
    const view = createNativeBinding({ sync, ast, is, fs }).viewOf(counting);
    let closed = false;
    return {
      view,
      counts,
      sent,
      handles,
      requests,
      root,
      file: path.join(root, 'main.ts').replace(/\\/g, '/'),
      close: () => {
        if (closed) return;
        closed = true;
        client.apiRequest = apiRequest;
        try {
          view.close();
        } finally {
          try {
            snapshot.dispose();
          } finally {
            api.close();
          }
        }
      },
    };
  } catch (error) {
    snapshot.dispose();
    api.close();
    throw error;
  }
}

/** One file: `Base` once, then `C0 .. C(n-1)`, each taking the class before it (`C0` takes `Base`), all registered. */
function registrations(n: number): string {
  const classes = ['export class Base {}'];
  for (let i = 0; i < n; i += 1) classes.push(`export class C${i} { constructor(readonly dep: ${i === 0 ? 'Base' : `C${i - 1}`}) {} }`);
  const tokens = Array.from({ length: n }, (_, i) => `{ token: C${i} }`).join(', ');
  return `${NEO}\n${classes.join('\n')}\nexport const container = defineBuilderConfig({ injections: [${tokens}] });\n`;
}

/** The counted reads of `extractForFile` on the file of `n` registrations. */
async function analysisCounts(n: number): Promise<Counts> {
  const opened = await openCounted(registrations(n));
  try {
    const result = new Analyzer(opened.view, { root: opened.root, validation: 'strict' }).extractForFile(opened.file);
    expect(result.errors.filter((error) => error.message.includes('NEO_CONFIG_UNSUPPORTED')), `${n} registrations read`).toEqual([]);
    return { ...opened.counts };
  } finally {
    opened.close();
  }
}

/** The counted `getSymbolAtLocation` of `planFileTransform` on `text`, and the plan or the error it gave. */
async function planCounts(text: string): Promise<{ symbols: number; plan?: FilePlan; error?: string }> {
  const opened = await openCounted(text);
  try {
    const options = {
      debugHelpers: false,
      testOverrides: false,
      tsconfig: `${opened.root}/tsconfig.json`,
      dependenciesOf: () => [],
      state: { registeredTokens: new Set<string>(), usedTokens: new Map(), generatedContainerVars: new Set<string>() },
    };
    try {
      const plan = planFileTransform({ view: opened.view, file: opened.file, context: { root: opened.root, validation: 'strict' }, options });
      return { symbols: opened.counts.getSymbolAtLocation, plan };
    } catch (error) {
      return { symbols: opened.counts.getSymbolAtLocation, error: error instanceof Error ? error.message : String(error) };
    }
  } finally {
    opened.close();
  }
}

/** `n` calls with an Identifier callee, none a marker: one `getSymbolAtLocation` each when asked one by one. */
const calls = (n: number): string => `function f() {}\n${Array.from({ length: n }, () => 'f();').join('\n')}\n`;

/** The requests only a class that is not plain needs: its members, its construct signatures, what they return. */
const EXTRA = ['getPropertyOfType', 'getSignaturesOfType', 'getReturnTypeOfSignature'] as const;

/** `registrations` with `Base` registered too, and a constructor in each class: a class with none reads the constructor it inherits. */
const plainRegistrations = (n: number): string =>
  registrations(n).replace('export class Base {}', 'export class Base { constructor() {} }').replace('injections: [', 'injections: [{ token: Base }, ');

const BRAND = "'InterfaceToken' = 'InterfaceToken'";

/** A class the analysis cannot take for plain without reading it, or a value of one, and the token it registers. */
const PINNED: Record<string, readonly [declarations: string, token: string]> = {
  'static __brand': [`export class A { static __brand: ${BRAND}; }`, 'A'],
  'static __brand as a string name': [`export class A { static '__brand': ${BRAND}; }`, 'A'],
  'static __brand as a computed name': [`export class A { static ['__brand']: ${BRAND}; }`, 'A'],
  'inherited __brand': [`export class Parent { static __brand: ${BRAND}; }\nexport class A extends Parent {}`, 'A'],
  'namespace __brand': [`export class A {}\nexport namespace A { export const __brand: ${BRAND}; }`, 'A'],
  'value of an instance __brand': [`export class A { __brand: ${BRAND}; }\nexport const a = new A();`, 'a'],
  'value of a parameter property __brand': [`export class A { constructor(readonly __brand: ${BRAND}) {} }\nexport const a = new A('InterfaceToken');`, 'a'],
  'class behind an alias': ['export class A {}\nexport const Alias = A;', 'Alias'],
  'mixin': [
    'export function mix<T extends new (...args: any[]) => object>(Parent: T) { return class extends Parent { extra = 1; }; }\n'
      + 'export class A {}\nexport const Mixed = mix(A);',
    'Mixed',
  ],
  'abstract class': ['export abstract class A {}', 'A'],
  'merged class and interface': ['export class A {}\nexport interface A { extra: string }', 'A'],
  'value of a merged class and interface': ['export class A {}\nexport interface A { extra: string }\nexport declare const a: A;', 'a'],
  'merged interface with a construct signature': [
    'export class B {}\nexport class A {}\nexport interface A { new (): B }\nexport declare const a: A;',
    'a',
  ],
};

/** The token ids and the errors of one registration of `token` after `declarations`. */
async function pinned(declarations: string, token: string): Promise<{ ids: string[]; errors: string[] }> {
  const opened = await openCounted(`${NEO}\n${declarations}\nexport const container = defineBuilderConfig({ injections: [{ token: ${token} }] });\n`);
  try {
    const analyzer = new Analyzer(opened.view, { root: opened.root, validation: 'strict' });
    const errors = analyzer.extractForFile(opened.file).errors.map((error) => error.message);
    return { ids: errors.length > 0 ? [] : analyzer.extractAll().flatMap((graph) => [...graph.nodes.keys()]), errors };
  } finally {
    opened.close();
  }
}

/** The extra requests of the analysis of `n` plain classes. */
async function extraRequests(n: number): Promise<Record<string, number>> {
  const opened = await openCounted(plainRegistrations(n));
  try {
    const analyzer = new Analyzer(opened.view, { root: opened.root, validation: 'strict' });
    expect(analyzer.extractForFile(opened.file).errors, `${n} registrations`).toEqual([]);
    expect(analyzer.extractAll().flatMap((graph) => [...graph.nodes.keys()]), `${n} registrations`).toHaveLength(n + 1);
    return Object.fromEntries(EXTRA.map((method) => [method, opened.requests[method] ?? 0]));
  } finally {
    opened.close();
  }
}

describe('grouped reads on the native binding', { timeout: 120_000 }, () => {
  it('native single reads send a list of one element and answer like the list', async () => {
    const text = 'export class Base {}\nexport const value: Base = new Base();\nexport const text = String(1);\n';
    const single = await openCounted(text);
    try {
      const list = await openCounted(text);
      try {
        /** The class name `Base` (it has a symbol, a type and a type of symbol) and the call `String(1)` (it has no symbol). */
        const nodesOf = (opened: Opened): { named: NodeRef; silent: NodeRef } => {
          const { view } = opened;
          const file = view.sourceFile(opened.file);
          if (file === undefined) throw new Error('the project has no main.ts');
          const nodes = walk(view, view.rootOf(file));
          const named = nodes.find((node) => view.syntax.is(node, 'Identifier') && view.syntax.literalTextOf(node) === 'Base');
          const silent = nodes.find((node) => view.syntax.is(node, 'CallExpression'));
          if (named === undefined || silent === undefined) throw new Error('the project lacks the nodes of the case');
          return { named, silent };
        };
        const alone = nodesOf(single);
        const grouped = nodesOf(list);
        const text1 = (opened: Opened, type: Parameters<ProgramView['semantics']['typeText']>[0]): string => opened.view.semantics.typeText(type);
        /** The length of the one array a call received, or -1 when the call sent anything else. */
        const asArrayOfOne = (call: unknown[] | undefined): number => (call !== undefined && call.length === 1 && Array.isArray(call[0]) ? call[0].length : -1);

        // Each single read comes first on a fresh view, so the call is really sent. It sends a list of one element.
        const symbol = single.view.semantics.symbolAt(alone.named);
        expect(symbol, 'the class name has a symbol').toBeDefined();
        expect(single.counts.getSymbolAtLocation, 'symbolAt sends one request').toBe(1);
        expect(asArrayOfOne(single.sent.getSymbolAtLocation[0]), 'symbolAt sends an array of one node').toBe(1);
        // A node with no symbol: the answer is undefined, through `[0]` of the array answer, not null and not missing.
        expect(single.view.semantics.symbolAt(alone.silent)).toBeUndefined();
        expect(single.counts.getSymbolAtLocation, 'the second symbolAt sends one request').toBe(2);
        expect(asArrayOfOne(single.sent.getSymbolAtLocation[1]), 'the node with no symbol is sent as an array of one node').toBe(1);

        const type = single.view.semantics.typeAt(alone.named);
        expect(single.counts.getTypeAtLocation, 'typeAt sends one request').toBe(1);
        expect(asArrayOfOne(single.sent.getTypeAtLocation[0]), 'typeAt sends an array of one node').toBe(1);

        const ofSymbol = single.view.semantics.typeOfSymbol(symbol as NonNullable<typeof symbol>);
        expect(single.counts.getTypeOfSymbol, 'typeOfSymbol sends one request').toBe(1);
        expect(asArrayOfOne(single.sent.getTypeOfSymbol[0]), 'typeOfSymbol sends an array of one symbol').toBe(1);

        // The list read of a node a single read answered is a cache hit: one request in all for that node.
        expect(single.view.semantics.symbolsAt([alone.named, alone.silent])).toEqual([symbol, undefined]);
        expect(single.counts.getSymbolAtLocation, 'a list over nodes already read sends nothing').toBe(2);

        // The reference is a list answer of the second view, which never saw a single read.
        const [listSymbol, listSilent] = list.view.semantics.symbolsAt([grouped.named, grouped.silent]);
        const [listType] = list.view.semantics.typesAt([grouped.named]);
        expect(listSilent, 'the list answers undefined for the node with no symbol').toBeUndefined();
        expect(single.view.semantics.nameOf(symbol as NonNullable<typeof symbol>)).toBe(list.view.semantics.nameOf(listSymbol as NonNullable<typeof listSymbol>));
        expect(text1(single, type)).toBe(text1(list, listType as NonNullable<typeof listType>));
        const [listOfSymbol] = list.view.semantics.typesOfSymbols([listSymbol as NonNullable<typeof listSymbol>]);
        expect(text1(single, ofSymbol)).toBe(text1(list, listOfSymbol as NonNullable<typeof listOfSymbol>));
      } finally {
        list.close();
      }
    } finally {
      single.close();
    }
  });

  it('native analysis requests do not grow with the registrations', async () => {
    const one = await analysisCounts(1);
    const twenty = await analysisCounts(20);
    // The three counted methods, each on its own and their sum: 20 registrations send as many requests as 1.
    expect(twenty).toEqual(one);
    const sum = (counts: Counts): number => counts.getSymbolAtLocation + counts.getTypeAtLocation + counts.getTypeOfSymbol;
    expect(sum(twenty)).toBe(sum(one));
    expect(sum(one), 'the analysis reads something').toBeGreaterThan(0);
  });

  it('native aliasedSymbol, typeFromTypeNode and typeArgumentsOf keep their answer per handle', async () => {
    const text = [
      'export class Base {}',
      'export namespace NS { export class Thing {} }',
      'import Alias = NS.Thing;',
      'export class Box<T> { constructor(readonly value: T) {} }',
      'export const box: Box<Base> = new Box(new Base());',
      'export const alias: Alias = new Alias();',
      '',
    ].join('\n');
    const opened = await openCounted(text);
    try {
      const { view } = opened;
      const file = view.sourceFile(opened.file);
      if (file === undefined) throw new Error('the project has no main.ts');
      const nodes = walk(view, view.rootOf(file));
      const aliasName = nodes.find((node) => view.syntax.is(node, 'ImportEqualsDeclaration'));
      const arrayNode = nodes.find((node) => view.syntax.is(node, 'TypeReference') && view.syntax.textOf(node).startsWith('Box'));
      if (aliasName === undefined || arrayNode === undefined) throw new Error('the project lacks the nodes of the case');
      const alias = view.semantics.symbolAt(view.syntax.nameOfDeclaration(aliasName) as NodeRef);
      expect(alias, 'the import alias has a symbol').toBeDefined();
      expect(view.semantics.symbolIs(alias as NonNullable<typeof alias>, 'alias'), 'it is an alias').toBe(true);

      const target = view.semantics.aliasedSymbol(alias as NonNullable<typeof alias>);
      expect(view.semantics.nameOf(target), 'the alias resolves to the class').toBe('Thing');
      expect(opened.handles.getAliasedSymbol, 'the first aliasedSymbol sends one request').toHaveLength(1);
      expect(view.semantics.aliasedSymbol(alias as NonNullable<typeof alias>), 'the second answer is the first').toBe(target);
      expect(opened.handles.getAliasedSymbol, 'the second aliasedSymbol sends no request').toHaveLength(1);

      const type = view.semantics.typeFromTypeNode(arrayNode);
      expect(view.semantics.typeText(type)).toBe('Box<Base>');
      expect(opened.handles.getTypeFromTypeNode, 'the first typeFromTypeNode sends one request').toHaveLength(1);
      expect(view.semantics.typeFromTypeNode(arrayNode), 'the second answer is the first').toBe(type);
      expect(opened.handles.getTypeFromTypeNode, 'the second typeFromTypeNode sends no request').toHaveLength(1);

      const args = view.semantics.typeArgumentsOf(type);
      expect(args.map((arg) => view.semantics.typeText(arg))).toEqual(['Base']);
      expect(opened.handles.getTypeArguments, 'the first typeArgumentsOf sends one request').toHaveLength(1);
      expect(view.semantics.typeArgumentsOf(type), 'the second answer is the first').toBe(args);
      expect(opened.handles.getTypeArguments, 'the second typeArgumentsOf sends no request').toHaveLength(1);
    } finally {
      opened.close();
    }
  });

  it('native propertyOf keeps its answer per type and name, a missing name included', async () => {
    const text = 'export class Holder { readonly dep = 1; readonly other = 2; }\nexport const holder: Holder = new Holder();\n';
    const opened = await openCounted(text);
    try {
      const { view } = opened;
      const file = view.sourceFile(opened.file);
      if (file === undefined) throw new Error('the project has no main.ts');
      const node = walk(view, view.rootOf(file)).find((candidate) => view.syntax.is(candidate, 'TypeReference'));
      if (node === undefined) throw new Error('the project lacks the type reference of the case');
      const type = view.semantics.typeFromTypeNode(node);
      const sent = (): number => opened.requests.getPropertyOfType ?? 0;

      const dep = view.semantics.propertyOf(type, 'dep');
      expect(dep === undefined ? undefined : view.semantics.nameOf(dep), 'the present property is found').toBe('dep');
      expect(sent(), 'the first read of a present name sends one request').toBe(1);
      expect(view.semantics.propertyOf(type, 'dep'), 'the second answer is the first').toBe(dep);
      expect(sent(), 'the second read of a present name sends no request').toBe(1);

      expect(view.semantics.propertyOf(type, 'missing'), 'a missing name answers undefined').toBeUndefined();
      expect(sent(), 'the first read of a missing name sends one request').toBe(2);
      expect(view.semantics.propertyOf(type, 'missing'), 'the missing name still answers undefined').toBeUndefined();
      expect(sent(), 'the second read of a missing name sends no request').toBe(2);

      const other = view.semantics.propertyOf(type, 'other');
      expect(other === undefined ? undefined : view.semantics.nameOf(other), 'another name has its own answer').toBe('other');
      expect(sent(), 'another name sends its own request').toBe(3);
    } finally {
      opened.close();
    }
  });

  it('native analysis reads each type node and type reference once per distinct handle', async () => {
    const opened = await openCounted(registrations(20));
    try {
      const result = new Analyzer(opened.view, { root: opened.root, validation: 'strict' }).extractForFile(opened.file);
      expect(result.errors.filter((error) => error.message.includes('NEO_CONFIG_UNSUPPORTED')), 'the registrations are read').toEqual([]);
      for (const read of ['getTypeFromTypeNode', 'getTypeArguments'] as const) {
        const distinct = new Set(opened.handles[read]).size;
        expect(distinct, `${read} reads something`).toBeGreaterThan(0);
        expect(opened.handles[read], `${read} requests, one per distinct handle`).toHaveLength(distinct);
      }
    } finally {
      opened.close();
    }
  });

  it('markerFacts requests do not grow with the calls of a file', async () => {
    const one = await planCounts(calls(1));
    const twenty = await planCounts(calls(20));
    expect(one.plan).toEqual({ kind: 'skip' });
    expect(twenty.plan).toEqual({ kind: 'skip' });
    // The whole `planFileTransform` count on the skip path, which returns after the one walk: 20 calls cost what 1 call costs.
    expect(twenty.symbols).toBe(one.symbols);
    expect(one.symbols, 'one call is read').toBeGreaterThan(0);
  });

  it('a file with no call gives skip and no request', async () => {
    const none = await planCounts('export const answer = 42;\n');
    expect(none.plan).toEqual({ kind: 'skip' });
    expect(none.symbols).toBe(0);
  });

  it('two unsupported markers throw for the first call in walk order', async () => {
    const lines = [
      "import * as neo from '@djodjonx/neosyringe';",
      "const kind = 'defineBuilderConfig';",
      'export const a = neo[kind]({ injections: [] });',
      'export const b = neo[kind]({ injections: [] });',
      'export const nested = String(neo[kind]({ injections: [] }));',
      '',
    ];
    const first = await planCounts(lines.join('\n'));
    expect(first.error).toMatch(/at .*main\.ts:3:18\. /);
    // A call nested in an argument is visited after its parent: the nested one at line 3 comes before the call of line 4.
    const outer = ["import * as neo from '@djodjonx/neosyringe';", "const kind = 'defineBuilderConfig';", 'export const n = String(neo[kind]({ injections: [] }));', 'export const m = neo[kind]({ injections: [] });', ''];
    const nested = await planCounts(outer.join('\n'));
    expect(nested.error).toMatch(/at .*main\.ts:3:25\. /);
    // The unsupported marker comes after a plain call and a marker call: the walk reaches them in order, none hides it.
    const after = [
      "import * as neo from '@djodjonx/neosyringe';",
      "const kind = 'defineBuilderConfig';",
      'function f() {}',
      'f();',
      'neo.defineBuilderConfig({ injections: [] });',
      'export const c = neo[kind]({ injections: [] });',
      '',
    ];
    const third = await planCounts(after.join('\n'));
    expect(third.error).toMatch(/at .*main\.ts:6:18\. /);
  });

  it('plain class sends no extra request', async () => {
    const none = Object.fromEntries(EXTRA.map((method) => [method, 0]));
    expect(await extraRequests(1)).toEqual(none);
    expect(await extraRequests(20)).toEqual(none);
    const answers: Record<string, { ids: string[]; errors: string[] }> = {};
    for (const [name, [declarations, token]] of Object.entries(PINNED)) answers[name] = await pinned(declarations, token);
    const id = (tokenId: string) => ({ ids: [tokenId], errors: [] });
    const refused = (message: string) => ({ ids: [], errors: [message] });
    const unfollowed = (token: string) =>
      refused(`NEO_TOKEN_UNSUPPORTED: interface-token-unfollowed '${token}': the build cannot follow it to its useInterface<T>() call`);
    expect(answers).toEqual({
      'static __brand': unfollowed('A'),
      'static __brand as a string name': unfollowed('A'),
      'static __brand as a computed name': unfollowed('A'),
      'inherited __brand': unfollowed('A'),
      'namespace __brand': unfollowed('A'),
      'value of an instance __brand': unfollowed('a'),
      'value of a parameter property __brand': unfollowed('a'),
      'class behind an alias': id('A_35d152ad'),
      'mixin': refused('NEO_TOKEN_UNSUPPORTED: local-declaration'),
      'abstract class': refused("Type mismatch: 'A' is abstract and cannot be instantiated. Add a concrete provider, or a factory."),
      'merged class and interface': id('A_35d152ad'),
      'value of a merged class and interface': id('A_35d152ad'),
      'merged interface with a construct signature': id('B_0aaefeda'),
    });
  });

  it('a dispose every type inherits is still read', () => {
    // The members of the global `Object` and `Function` answer by name, and are not listed among the properties of a type.
    // A program with its library: without one, the compiler gives a function type no member of `Function`.
    const cases = {
      Object: ['declare global { interface Object { dispose(): void } }\nexport class A {}', '{ token: A }'],
      Function: [
        'declare global { interface Function { dispose(): void } }\nexport interface Job { (): void }',
        "{ token: useInterface<Job>(), provider: (): Job => () => {}, useFactory: true, dependencies: [], lifecycle: 'transient' }",
      ],
    } as const;
    for (const [owner, [declarations, registration]] of Object.entries(cases)) {
      const program = createVirtualProgram(
        'inherited.ts',
        `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';\n${declarations}\nexport const container = defineBuilderConfig({ injections: [${registration}] });\n`,
      );
      const nodes = new Analyzer(program, analysisContext()).extractAll().flatMap((graph) => [...graph.nodes.values()]);
      expect(nodes.map((node) => node.service.isDisposable), owner).toEqual([true]);
    }
  });

  it('native view checks the shape of an abstract token', async () => {
    const registration = (name: string, token: string, provider: string): string =>
      `export const ${name} = defineBuilderConfig({ name: '${name}', injections: [{ token: ${token}, provider: ${provider} }] });`;
    const opened = await openCounted([
      NEO,
      'export abstract class Port { abstract go(): string; abstract stop(): void }',
      'export class Half { go() { return \'ok\' } }',
      'export abstract class Repo<T> { abstract get(): T }',
      'export class UserRepo extends Repo<string> { get() { return \'ok\' } }',
      'export abstract class Guarded { private secret = 1; protected n = 2; abstract go(): string; hint?(): void; later?: string; use() { return this.secret; } }',
      'export abstract class GuardedToo extends Guarded {}',
      'export class Alike { go() { return 1 } use() { return 1 } }',
      'export class Short { go() { return \'ok\' } }',
      'export abstract class Held { abstract go(): string }',
      'export const Expr = class { run() { return 1 } };',
      registration('expression', 'Held', 'Expr'),
      registration('wrong', 'Port', 'Half'),
      registration('generic', 'Repo', 'UserRepo'),
      registration('alike', 'Guarded', 'Alike'),
      registration('short', 'GuardedToo', 'Short'),
    ].join('\n'));
    try {
      const analyzer = new Analyzer(opened.view, { root: opened.root, validation: 'strict' });
      const refused = [
        "Type mismatch: Provider 'Expr' is not assignable to token type 'Held'.",
        "Type mismatch: Provider 'Half' is not assignable to token type 'Port'.",
        "Type mismatch: Provider 'Short' is not assignable to token type 'GuardedToo'.",
      ];
      expect(analyzer.extractForFile(opened.file).errors.map((error) => error.message).sort()).toEqual(refused);
      expect((analyzer.extract().errors ?? []).map((error) => error.message).sort()).toEqual(refused);
    } finally {
      opened.close();
    }
  });

  describe('native view keeps the single reads that still sent a request', () => {
    const SOURCE = [
      'export class Base {}',
      'export namespace NS { export class Thing {} }',
      'import Alias = NS.Thing;',
      'declare global { interface Array<T> { length: number } }',
      'export const list: Array<Base> = new Array<Base>();',
      'export const one: Base = new Base();',
      '',
    ].join('\n');

    /** Opens `SOURCE`, and gives the request count of `method` and the nodes of the case. */
    async function openCase(): Promise<{ opened: Opened; sent: (method: string) => number; nodes: NodeRef[] }> {
      const opened = await openCounted(SOURCE);
      const file = opened.view.sourceFile(opened.file);
      if (file === undefined) {
        opened.close();
        throw new Error('the project has no main.ts');
      }
      return { opened, sent: (method) => opened.requests[method] ?? 0, nodes: walk(opened.view, opened.view.rootOf(file)) };
    }

    it('native typeIs array keeps its answer per type', async () => {
      const { opened, sent, nodes } = await openCase();
      try {
        const { view } = opened;
        const reference = (text: string): NodeRef | undefined => nodes.find((node) => view.syntax.is(node, 'TypeReference') && view.syntax.textOf(node) === text);
        const arrayNode = reference('Array<Base>');
        const plainNode = reference('Base');
        if (arrayNode === undefined || plainNode === undefined) throw new Error('the project lacks the type references of the case');
        const array = view.semantics.typeFromTypeNode(arrayNode);
        const plain = view.semantics.typeFromTypeNode(plainNode);
        expect(view.semantics.typeIs(array, 'array'), 'the array type is an array').toBe(true);
        expect(sent('isArrayType'), 'the first read of an array type sends one request').toBe(1);
        expect(view.semantics.typeIs(array, 'array'), 'the array type is still an array').toBe(true);
        expect(sent('isArrayType'), 'the second read of an array type sends no request').toBe(1);
        expect(view.semantics.typeIs(plain, 'array'), 'a class type is no array').toBe(false);
        expect(sent('isArrayType'), 'the first read of a non-array type sends one request').toBe(2);
        expect(view.semantics.typeIs(plain, 'array'), 'a class type is still no array').toBe(false);
        expect(sent('isArrayType'), 'the second read of a non-array type sends no request, a false answer is kept').toBe(2);
      } finally {
        opened.close();
      }
    });

    it('native typeOfSymbol at a location keeps its answer per symbol and location', async () => {
      const { opened, sent, nodes } = await openCase();
      try {
        const { view } = opened;
        const names = nodes.filter((node) => view.syntax.is(node, 'Identifier') && view.syntax.literalTextOf(node) === 'Base');
        const [name, other] = names;
        if (name === undefined || other === undefined) throw new Error('the project lacks the nodes of the case');
        const symbol = view.semantics.symbolAt(name);
        if (symbol === undefined) throw new Error('the class name has no symbol');
        const type = view.semantics.typeOfSymbol(symbol, name);
        expect(sent('getTypeOfSymbolAtLocation'), 'the first read sends one request').toBe(1);
        expect(view.semantics.typeOfSymbol(symbol, name), 'the second answer is the first').toBe(type);
        expect(sent('getTypeOfSymbolAtLocation'), 'the second read of one symbol and location sends no request').toBe(1);
        view.semantics.typeOfSymbol(symbol, other);
        expect(sent('getTypeOfSymbolAtLocation'), 'another location sends its own request').toBe(2);
      } finally {
        opened.close();
      }
    });

    it('native immediateAliasOf keeps its answer per alias', async () => {
      const { opened, sent, nodes } = await openCase();
      try {
        const { view } = opened;
        const declaration = nodes.find((node) => view.syntax.is(node, 'ImportEqualsDeclaration'));
        if (declaration === undefined) throw new Error('the project lacks the import alias');
        const alias = view.semantics.symbolAt(view.syntax.nameOfDeclaration(declaration) as NodeRef);
        if (alias === undefined) throw new Error('the import alias has no symbol');
        const target = view.semantics.immediateAliasOf(alias);
        expect(target === undefined ? undefined : view.semantics.nameOf(target), 'the alias points at NS.Thing').toBeDefined();
        expect(sent('getImmediateAliasedSymbol'), 'the first read sends one request').toBe(1);
        expect(view.semantics.immediateAliasOf(alias), 'the second answer is the first').toBe(target);
        expect(sent('getImmediateAliasedSymbol'), 'the second read sends no request').toBe(1);
      } finally {
        opened.close();
      }
    });

    it('native exportsOf keeps its answer per module symbol', async () => {
      const { opened, sent, nodes } = await openCase();
      try {
        const { view } = opened;
        const declaration = nodes.find((node) => view.syntax.is(node, 'ModuleDeclaration'));
        if (declaration === undefined) throw new Error('the project lacks the namespace');
        const namespace = view.semantics.symbolAt(view.syntax.nameOfDeclaration(declaration) as NodeRef);
        if (namespace === undefined) throw new Error('the namespace has no symbol');
        const exported = view.semantics.exportsOf(namespace);
        expect(exported.map((symbol) => view.semantics.nameOf(symbol)), 'the namespace exports Thing').toEqual(['Thing']);
        expect(sent('getExportsOfModule'), 'the first read sends one request').toBe(1);
        const again = view.semantics.exportsOf(namespace);
        expect(sent('getExportsOfModule'), 'the second read sends no request').toBe(1);
        expect(again, 'the second answer is the first').toBe(exported);
      } finally {
        opened.close();
      }
    });

    it('native typeText keeps its answer per type', async () => {
      const { opened, sent, nodes } = await openCase();
      try {
        const { view } = opened;
        const node = nodes.find((candidate) => view.syntax.is(candidate, 'TypeReference') && view.syntax.textOf(candidate) === 'Array<Base>');
        if (node === undefined) throw new Error('the project lacks the array type reference');
        const type = view.semantics.typeFromTypeNode(node);
        const text = view.semantics.typeText(type);
        expect(text, 'the array type prints as Base[]').toBe('Base[]');
        expect(sent('typeToString'), 'the first read sends one request').toBe(1);
        expect(view.semantics.typeText(type), 'the second text is the first').toBe(text);
        expect(sent('typeToString'), 'the second read sends no request').toBe(1);
        expect(view.semantics.typeTextAt(type, node), 'typeTextAt still prints the type').toBe('Base[]');
        expect(view.semantics.typeTextAt(type, node), 'typeTextAt is not kept').toBe('Base[]');
        expect(sent('typeToString'), 'each typeTextAt sends its own request').toBe(3);
      } finally {
        opened.close();
      }
    });

    it('native declaredTypeOf keeps its answer per symbol', async () => {
      const { opened, sent, nodes } = await openCase();
      try {
        const { view } = opened;
        const name = nodes.find((node) => view.syntax.is(node, 'Identifier') && view.syntax.literalTextOf(node) === 'Base');
        if (name === undefined) throw new Error('the project lacks the class name');
        const symbol = view.semantics.symbolAt(name);
        if (symbol === undefined) throw new Error('the class name has no symbol');
        const type = view.semantics.declaredTypeOf(symbol);
        expect(sent('getDeclaredTypeOfSymbol'), 'the first read sends one request').toBe(1);
        expect(view.semantics.declaredTypeOf(symbol), 'the second answer is the first').toBe(type);
        expect(sent('getDeclaredTypeOfSymbol'), 'the second read sends no request').toBe(1);
      } finally {
        opened.close();
      }
    });
  });
});
