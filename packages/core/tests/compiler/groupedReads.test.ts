import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Analyzer } from '../../src/analyzer/Analyzer';
import { planFileTransform, type FilePlan } from '../../src/app/planFileTransform';
import type { NativeProgram } from '../../src/bindings/typescript-native';
import { createNativeBinding } from '../../src/bindings/typescript-native';
import { loadNative, mkdtempProject, releaseProjects, writeProject } from '../compilerSession/open';

// Acceptance line -> test:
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
