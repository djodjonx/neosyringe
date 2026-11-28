import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setImmediate as tick } from 'node:timers/promises';
import { afterAll, describe, expect, it } from 'vitest';
import {
  BINDINGS,
  constructionPairs,
  describeOp,
  describeProbe,
  disposalPairs,
  probeAsOp,
  runCompositionModel,
  type Binding,
  type CompositionEvent,
  type CompositionOp,
  type CompositionScenario,
  type Token,
} from '../../packages/core/tests/helpers/f-composition-model';
import { bundleProgram, disposePilotBuilds, loadBundleModule } from '../bench/lib/pilot-build.mjs';

// Proof `integration-composition` (implementation/REVUE-FINALE.md), on the product as a consumer gets it: the program of
// fixtures/t12-composition.ts goes through the real esbuild plugin and runs. Scope inputs, an alias, resolveMany, a bounded
// concurrent initialization, a `useContainer` parent and disposal answer what the independent model of
// packages/core/tests/helpers/f-composition-model.ts says, in the four admissible cells (full and minimal, open and
// closed). A distinct full-profile scenario asks overrideMany while a destroy is requested. Not admissible, and why:
// - minimal for the overrideMany scenario: the minimal profile never has `overrideMany` (docs/guide/profiles.md);
// - closed with an input among the roots: an input is bound by `createScope`, it has no registration, so the closed
//   roots are the services and the alias, never `Req` or `Lim` (the analyzer answers NEO_MISSING_PROVIDER).
// Needs a fresh `pnpm build`. The only waits are promises the test opens; `tick` yields to the event loop, it is no timer.

const fixture = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures/t12-composition.ts'), 'utf8');

type Profile = 'full' | 'minimal';
type Mode = 'open' | 'closed';

interface Cell {
  readonly profile: Profile;
  readonly mode: Mode;
}

const CELLS: readonly Cell[] = (['full', 'minimal'] as const).flatMap((profile) => (['open', 'closed'] as const).map((mode) => ({ profile, mode })));
const CONCURRENCY: readonly number[] = [1, 3];

function replaceOnce(text: string, from: string, to: string): string {
  if (!text.includes(from)) throw new Error(`the fixture lost ${from}`);
  return text.replace(from, to);
}

function sourceOf(cell: Cell, concurrency: number): string {
  let text = replaceOnce(fixture, "profile: 'full'", `profile: '${cell.profile}'`);
  text = replaceOnce(text, 'concurrency: 1', `concurrency: ${concurrency}`);
  return replaceOnce(text, '// CLOSED-ROOTS', cell.mode === 'closed' ? "optimization: { mode: 'closed', roots: [c, d, twin, B, E] }," : '');
}

const builds = new Map<string, Promise<string>>();

function bundle(cell: Cell, concurrency: number, testOverrides: boolean): Promise<string> {
  const key = `${cell.profile}-${cell.mode}-${concurrency}-${testOverrides}`;
  const known = builds.get(key);
  if (known !== undefined) return known;
  const pending = bundleProgram(sourceOf(cell, concurrency), { testOverrides }, testOverrides ? 'test' : 'production');
  builds.set(key, pending);
  return pending;
}

afterAll(disposePilotBuilds);

function member(owner: object, name: string): ((...args: unknown[]) => unknown) | undefined {
  const found: unknown = Reflect.get(owner, name);
  return typeof found === 'function' ? (...args: unknown[]) => Reflect.apply(found, owner, args) : undefined;
}

function call(owner: object, name: string, ...args: unknown[]): unknown {
  const method = member(owner, name);
  if (method === undefined) throw new Error(`missing member ${name}`);
  return method(...args);
}

function codeOf(error: unknown): string {
  if (!(error instanceof Error)) return '';
  const code: unknown = Reflect.get(error, 'code');
  return typeof code === 'string' ? code : error.name;
}

function tagOf(value: unknown): string {
  if (typeof value === 'object' && value !== null) {
    const tag: unknown = Reflect.get(value, 'tag');
    if (typeof tag === 'string') return tag;
  }
  return 'other';
}

function objectOf(value: unknown): object {
  if (typeof value !== 'object' || value === null) throw new Error('not an object');
  return value;
}

interface Deferred {
  promise: Promise<void>;
  open: () => void;
}

function deferred(): Deferred {
  let open = (): void => {};
  const promise = new Promise<void>((done) => {
    open = done;
  });
  return { promise, open };
}

interface Probe {
  log: string[];
  saved: unknown[];
  counts: Record<string, number>;
}

interface Program {
  readonly exports: Record<string, unknown>;
  readonly probe: Probe;
}

function programOf(code: string): Program {
  const exports = objectOf(loadBundleModule(code));
  const probe = Reflect.get(exports, 'probe');
  if (typeof probe !== 'object' || probe === null) throw new Error('the program exports no probe');
  return { exports: Object.fromEntries(Reflect.ownKeys(exports).filter((key): key is string => typeof key === 'string').map((key) => [key, Reflect.get(exports, key)])), probe: probe as Probe };
}

function tokenOf(program: Program, token: Token): unknown {
  const exported = program.exports[token === 'twin' ? 'twin' : token];
  if (exported === undefined) throw new Error(`missing export ${token}`);
  return exported;
}

function valuesOf(program: Program, binding: Binding): unknown {
  const req = { token: program.exports.req, useValue: { id: binding === 'missing' ? 'x' : BINDINGS[binding].id } };
  if (binding === 'missing') return { values: [req] };
  return { values: [req, { token: program.exports.lim, useValue: { n: BINDINGS[binding].n } }] };
}

interface Answer {
  readonly result: Pick<CompositionEvent, 'code' | 'value' | 'delivery'>;
  readonly running: number;
  readonly before?: readonly CompositionEvent[];
}

function tally(log: readonly string[], prefix: 'build:' | 'dispose:'): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const entry of log) {
    if (entry.startsWith(prefix)) counts[entry.slice(prefix.length)] = (counts[entry.slice(prefix.length)] ?? 0) + 1;
  }
  return counts;
}

function misorderedIn(segment: readonly string[], prefix: 'build:' | 'dispose:', pairs: ReadonlyArray<readonly [string, string]>): string[] {
  const found: string[] = [];
  for (const [first, later] of pairs) {
    const a = segment.indexOf(`${prefix}${first}`);
    const b = segment.indexOf(`${prefix}${later}`);
    if (a >= 0 && b >= 0 && a > b) found.push(`${prefix}${later} before ${prefix}${first}`);
  }
  return found;
}

async function settled(promise: unknown, running: number): Promise<Answer> {
  if (!(promise instanceof Promise)) throw new Error('not a promise');
  try {
    await promise;
    return { result: { code: '', value: '', delivery: 'value' }, running };
  } catch (error) {
    return { result: { code: codeOf(error), value: '', delivery: 'reject' }, running };
  }
}

function scopeAt(scopes: readonly object[], index: number): object {
  const scope = scopes[index];
  if (scope === undefined) throw new Error(`the scenario names scope ${index}, which was never made`);
  return scope;
}

async function perform(program: Program, scopes: object[], op: CompositionOp, gates: readonly Deferred[]): Promise<Answer> {
  const value = (text: string): Answer => ({ result: { code: '', value: text, delivery: 'value' }, running: -1 });
  const sync = (error: unknown): Answer => ({ result: { code: codeOf(error), value: '', delivery: 'sync' }, running: -1 });
  const attempt = (run: () => unknown): Answer => {
    try {
      return value(tagOf(run()));
    } catch (error) {
      return sync(error);
    }
  };
  if (op.kind === 'resolveUnbound') return attempt(() => call(scopeAt(scopes, 0), 'resolve', tokenOf(program, op.token)));
  if (op.kind === 'createScope') {
    try {
      scopes.push(objectOf(call(scopeAt(scopes, op.from), 'createScope', valuesOf(program, op.binding))));
      return value('scope');
    } catch (error) {
      return sync(error);
    }
  }
  if (op.kind === 'resolve') return attempt(() => call(scopeAt(scopes, op.scope), 'resolve', tokenOf(program, op.token)));
  if (op.kind === 'resolveMany') {
    try {
      const answers: unknown = call(scopeAt(scopes, op.scope), 'resolveMany', op.tokens.map((token) => tokenOf(program, token)));
      if (!Array.isArray(answers)) throw new Error('resolveMany did not answer an array');
      return value(`[${answers.map(tagOf).join('|')}]`);
    } catch (error) {
      return sync(error);
    }
  }
  if (op.kind === 'destroy') return settled(call(scopeAt(scopes, op.scope), 'destroy'), -1);
  if (op.kind === 'destroyParent') return settled(call(objectOf(program.exports.parent), 'destroy'), -1);
  // initialize: a held one reads how many factories run at once before the gates are opened.
  const pending = call(scopeAt(scopes, op.scope), 'initialize');
  const outcome = settled(pending, -1);
  if (op.held !== true) {
    for (const gate of gates) gate.open();
    return outcome;
  }
  await tick();
  const running = program.probe.counts.active ?? 0;
  const before: CompositionEvent[] = [];
  for (const during of op.during ?? []) {
    const mark = program.probe.log.length;
    const answer = await perform(program, scopes, probeAsOp(op.scope, during), gates);
    const segment = program.probe.log.slice(mark);
    before.push({
      op: describeProbe(op.scope, during),
      ...answer.result,
      built: Object.keys(tally(segment, 'build:')).sort(),
      disposed: Object.keys(tally(segment, 'dispose:')).sort(),
      running: -1,
    });
  }
  for (const gate of gates) gate.open();
  return { ...(await outcome), running, before };
}

interface Observed {
  readonly events: CompositionEvent[];
  readonly constructs: Record<string, number>;
  readonly disposals: Record<string, number>;
  readonly peak: number;
  readonly misordered: string[];
}

/** Destroys a scope the scenario may have destroyed already. */
async function destroyIfOpen(scope: object): Promise<void> {
  try {
    await call(scope, 'destroy');
  } catch (error) {
    if (codeOf(error) !== 'NEO_CONTAINER_DESTROYED') throw error;
  }
}

async function runCompiled(cell: Cell, scenario: CompositionScenario): Promise<Observed> {
  const program = programOf(await bundle(cell, scenario.concurrency, false));
  const box = objectOf(program.exports.box);
  const gates = [deferred(), deferred()];
  program.probe.saved.push(gates[0]?.promise, gates[1]?.promise);
  const scopes: object[] = [box];
  const events: CompositionEvent[] = [];
  const misordered: string[] = [];
  try {
    for (const op of scenario.ops) {
      const mark = program.probe.log.length;
      const answer = await perform(program, scopes, op, gates);
      const segment = program.probe.log.slice(mark);
      misordered.push(...misorderedIn(segment, 'build:', constructionPairs()), ...misorderedIn(segment, 'dispose:', disposalPairs()));
      events.push(...(answer.before ?? []));
      events.push({
        op: describeOp(op),
        ...answer.result,
        built: Object.keys(tally(segment, 'build:')).sort(),
        disposed: Object.keys(tally(segment, 'dispose:')).sort(),
        running: answer.running,
      });
    }
    return {
      events,
      constructs: tally(program.probe.log, 'build:'),
      disposals: tally(program.probe.log, 'dispose:'),
      peak: program.probe.counts.peak ?? 0,
      misordered,
    };
  } finally {
    for (const gate of gates) gate.open();
    await tick();
    for (const scope of scopes.slice(1).reverse()) await destroyIfOpen(scope);
    await call(box, 'destroy');
    await call(objectOf(program.exports.parent), 'destroy');
  }
}

/** Container 0 is given no inputs; scopes 1 and 2 are made from it with their own values and share the parent. */
function mainScenario(mode: Mode, concurrency: number): CompositionScenario {
  const ops: CompositionOp[] = [
    { kind: 'resolveUnbound', token: 'c' },
    { kind: 'createScope', from: 0, binding: 'missing' },
    { kind: 'createScope', from: 0, binding: 'one' },
    { kind: 'resolve', scope: 1, token: 'c' },
    { kind: 'resolveMany', scope: 1, tokens: ['c'] },
    { kind: 'createScope', from: 0, binding: 'two' },
    {
      kind: 'initialize',
      scope: 1,
      held: true,
      during: [
        { kind: 'resolve', token: 'c' },
        { kind: 'resolve', token: 'twin' },
        { kind: 'resolveMany', tokens: ['c', 'd'] },
        { kind: 'resolveMany', tokens: [] },
        { kind: 'createScope', binding: 'one' },
      ],
    },
    { kind: 'initialize', scope: 1 },
    { kind: 'resolveMany', scope: 1, tokens: ['c', 'd', 'twin', 'B'] },
    { kind: 'resolve', scope: 1, token: 'twin' },
    { kind: 'resolveMany', scope: 1, tokens: ['E', 'A', 'c'] },
    { kind: 'resolve', scope: 1, token: 'A' },
    { kind: 'resolve', scope: 1, token: 'Base' },
    { kind: 'initialize', scope: 2 },
    { kind: 'resolve', scope: 2, token: 'd' },
    { kind: 'resolveMany', scope: 2, tokens: ['B', 'twin', 'c'] },
    { kind: 'destroy', scope: 1 },
    { kind: 'resolve', scope: 1, token: 'c' },
    { kind: 'resolveMany', scope: 1, tokens: [] },
    { kind: 'initialize', scope: 1 },
    { kind: 'createScope', from: 1, binding: 'one' },
    { kind: 'destroy', scope: 1 },
    { kind: 'resolve', scope: 2, token: 'c' },
    { kind: 'destroyParent' },
    { kind: 'resolve', scope: 2, token: 'd' },
    { kind: 'resolveMany', scope: 2, tokens: ['c'] },
    { kind: 'createScope', from: 0, binding: 'one' },
    { kind: 'destroy', scope: 2 },
    { kind: 'destroy', scope: 2 },
    { kind: 'destroyParent' },
    { kind: 'destroy', scope: 0 },
    { kind: 'createScope', from: 0, binding: 'one' },
  ];
  return { ops, mode, concurrency };
}

/** The parent is closed first: the scope that lives on is refused, and still releases its own services once. */
function parentFirstScenario(mode: Mode, concurrency: number): CompositionScenario {
  const ops: CompositionOp[] = [
    { kind: 'createScope', from: 0, binding: 'two' },
    { kind: 'initialize', scope: 1 },
    { kind: 'resolve', scope: 1, token: 'B' },
    { kind: 'destroyParent' },
    { kind: 'resolve', scope: 1, token: 'B' },
    { kind: 'resolveMany', scope: 1, tokens: ['c', 'd'] },
    { kind: 'destroy', scope: 1 },
    { kind: 'destroy', scope: 1 },
    { kind: 'destroyParent' },
  ];
  return { ops, mode, concurrency };
}

const SCENARIOS: ReadonlyArray<{ title: string; make: (mode: Mode, concurrency: number) => CompositionScenario }> = [
  { title: 'inputs, alias, resolveMany, concurrent initialization, parent and disposal', make: mainScenario },
  { title: 'the parent is closed under a live scope', make: parentFirstScenario },
];

describe('T12-P18 integration-composition on the compiled product', () => {
  for (const cell of CELLS) {
    for (const concurrency of CONCURRENCY) {
      for (const scenario of SCENARIOS) {
        it(`T12-P18 equals the independent model: ${scenario.title} (N=${concurrency}, ${cell.profile} ${cell.mode})`, async () => {
          const plan = scenario.make(cell.mode, concurrency);
          const expected = runCompositionModel(plan);
          const actual = await runCompiled(cell, plan);
          expect(actual.events).toEqual(expected.events);
          expect(actual.constructs).toEqual(expected.constructs);
          expect(actual.disposals).toEqual(expected.disposals);
          // No double destruction, and the order the graph forces holds.
          for (const [name, disposed] of Object.entries(actual.disposals)) {
            expect(disposed, `${name} is disposed once per construction`).toBeLessThanOrEqual(actual.constructs[name] ?? 0);
          }
          expect(actual.misordered).toEqual([]);
          expect(actual.peak).toBeLessThanOrEqual(concurrency);
        }, 60_000);
      }
    }
  }
});

// A second, full-profile program: two services whose disposer a test holds, and `overrideMany` asked while destroy is
// requested. Written from docs/guide/states-and-ownership.md: a container that is destroying answers `resolve` as destroyed
// and refuses `overrideMany` as busy; a destroyed one refuses it as destroyed; a mock is never installed after a close.
const OVERRIDE_PROGRAM = `
import { defineBuilderConfig } from '@djodjonx/neosyringe';

export const probe: { gate: Promise<void> | undefined; built: Record<string, number>; disposed: Record<string, number>; mocks: number } = {
  gate: undefined,
  built: {},
  disposed: {},
  mocks: 0,
};

export class X {
  constructor() { probe.built.X = (probe.built.X ?? 0) + 1; }
  async dispose(): Promise<void> {
    probe.disposed.X = (probe.disposed.X ?? 0) + 1;
    await probe.gate;
  }
}

export class Y {
  constructor() { probe.built.Y = (probe.built.Y ?? 0) + 1; }
  dispose(): void { probe.disposed.Y = (probe.disposed.Y ?? 0) + 1; }
}

export const box = defineBuilderConfig({
  name: 'OverrideBox',
  injections: [{ token: X }, { token: Y }],
});

export const mock = (): { name: string } => {
  probe.mocks += 1;
  return { name: 'mock' };
};
`;

interface OverrideProbe {
  gate: Promise<void> | undefined;
  built: Record<string, number>;
  disposed: Record<string, number>;
  mocks: number;
}

/** The probe of the program, checked: an object whose `built` and `disposed` are objects and whose `mocks` is a number. */
function isOverrideProbe(value: unknown): value is OverrideProbe {
  if (typeof value !== 'object' || value === null) return false;
  const built: unknown = Reflect.get(value, 'built');
  const disposed: unknown = Reflect.get(value, 'disposed');
  const mocks: unknown = Reflect.get(value, 'mocks');
  return typeof built === 'object' && built !== null && typeof disposed === 'object' && disposed !== null && typeof mocks === 'number';
}

function overrideProbeOf(exports: object): OverrideProbe {
  const probe: unknown = Reflect.get(exports, 'probe');
  if (!isOverrideProbe(probe)) throw new Error('the program exports no override probe');
  return probe;
}

async function rejectionOf(promise: unknown): Promise<unknown> {
  if (!(promise instanceof Promise)) throw new Error('not a promise');
  return promise.then(() => undefined, (error: unknown) => error);
}

describe('T12-P18 overrideMany while destroy is requested', () => {
  it('T12-P18 overrideMany is BUSY while destroy waits for a disposer, DESTROYED after it, installs no mock and disposes nothing twice', async () => {
    const code = await bundleProgram(OVERRIDE_PROGRAM, { testOverrides: true }, 'test');
    const exports = objectOf(loadBundleModule(code));
    const probe = overrideProbeOf(exports);
    const box = objectOf(Reflect.get(exports, 'box'));
    const X = Reflect.get(exports, 'X');
    const Y = Reflect.get(exports, 'Y');
    const mock = Reflect.get(exports, 'mock');
    const release = deferred();
    probe.gate = release.promise;
    try {
      await call(box, 'initialize');
      call(box, 'resolve', X);
      call(box, 'resolve', Y);
      expect(probe.built).toEqual({ X: 1, Y: 1 });

      // destroy is requested and waits for the disposer of X.
      let destroyed = false;
      const destroying = Promise.resolve(call(box, 'destroy')).then(() => {
        destroyed = true;
      });
      await tick();
      expect(destroyed).toBe(false);
      // Y is closed, X is held on its disposer. The batch and a second destroy are asked now; neither may close anything again.
      // Nothing below awaits them before the counts are read: a product that accepted either would stay pending on the held disposer.
      expect(probe.disposed).toEqual({ X: 1, Y: 1 });
      const refused = rejectionOf(call(box, 'overrideMany', [[X, mock], [Y, mock]]));
      let secondDone = false;
      const second = Promise.resolve(call(box, 'destroy')).then(() => {
        secondDone = true;
      });
      second.catch(() => {});
      await tick();
      expect(probe.disposed).toEqual({ X: 1, Y: 1 });
      expect(probe.mocks).toBe(0);
      expect(secondDone).toBe(false);
      expect(codeOf(await refused)).toBe('NEO_CONTAINER_BUSY');
      expect(probe.mocks).toBe(0);
      expect(codeOf((() => { try { call(box, 'resolve', X); } catch (error) { return error; } return undefined; })())).toBe('NEO_CONTAINER_DESTROYED');

      release.open();
      await destroying;
      await second;
      expect(secondDone).toBe(true);
      expect(probe.disposed).toEqual({ X: 1, Y: 1 });
      expect(codeOf(await rejectionOf(call(box, 'overrideMany', [[X, mock], [Y, mock]])))).toBe('NEO_CONTAINER_DESTROYED');
      expect(probe.mocks).toBe(0);
      await call(box, 'destroy');
      expect(probe.disposed).toEqual({ X: 1, Y: 1 });
      expect(codeOf((() => { try { call(box, 'resolve', Y); } catch (error) { return error; } return undefined; })())).toBe('NEO_CONTAINER_DESTROYED');
    } finally {
      release.open();
    }
  }, 60_000);

  it('T12-P18 the minimal profile has no overrideMany in the compiled product', async () => {
    const code = await bundleProgram(OVERRIDE_PROGRAM.replace("name: 'OverrideBox',", "name: 'OverrideBox',\n  runtime: { profile: 'minimal' },"), { testOverrides: true }, 'test');
    const box = objectOf(Reflect.get(objectOf(loadBundleModule(code)), 'box'));
    expect(member(box, 'overrideMany')).toBeUndefined();
    await call(box, 'destroy');
  }, 60_000);
});
