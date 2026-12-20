import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { NodeRef, ProgramView } from '../../src/compiler';
import { Analyzer } from '../../src/analyzer/Analyzer';
import { planFileTransform, type FilePlan } from '../../src/app/planFileTransform';
import type { NativeProgram } from '../../src/bindings/typescript-native';
import { createNativeBinding } from '../../src/bindings/typescript-native';
import { loadNative, mkdtempProject, releaseProjects, writeProject } from '../compilerSession/open';
import { walk } from './observe';

// Acceptance line -> test:
// A1 native single reads send a list of one element and answer like the list
// A4 native analysis requests do not grow with the registrations
// A5 markerFacts requests do not grow with the calls of a file; two unsupported markers throw for the first; a file with no call

afterEach(() => releaseProjects());

const COUNTED = ['getSymbolAtLocation', 'getTypeAtLocation', 'getTypeOfSymbol'] as const;
type Counted = (typeof COUNTED)[number];
type Counts = Record<Counted, number>;

const NEO = "import { defineBuilderConfig } from '@djodjonx/neosyringe';";

interface Opened {
  readonly view: ReturnType<ReturnType<typeof createNativeBinding>['viewOf']>;
  readonly counts: Counts;
  /** The arguments of each counted call, in call order. */
  readonly sent: Record<Counted, unknown[][]>;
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
  try {
    const project = snapshot.getProjects()[0];
    if (project === undefined) throw new Error('the project did not open');
    const program = project.program as unknown as NativeProgram;
    const checker = new Proxy(program.getProject().checker, {
      get(target, name, receiver) {
        const member: unknown = Reflect.get(target, name, receiver);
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
      root,
      file: path.join(root, 'main.ts').replace(/\\/g, '/'),
      close: () => {
        if (closed) return;
        closed = true;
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
});
