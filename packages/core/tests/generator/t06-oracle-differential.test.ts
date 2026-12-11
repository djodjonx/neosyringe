import { setImmediate as tick } from 'node:timers/promises';
import { describe, expect, it } from 'vitest';
import { MATRIX, deferred, label, member, withRun, type Deferred, type Run, type Spec } from '../helpers/f-build';
import { EMITTERS, loadSource } from '../helpers/t06-run';
import {
  LifecycleController,
  OwnershipJournal,
  closeJournal,
  type CloseEntry,
  type InitJob,
} from '../helpers/t06-oracle';

/**
 * T06 (topic 06), the generated state machine against the reference one. pack implementation/topics/06.md:71 asks for the
 * four behaviours of the provided LifecycleController: cancellation, joins, a resource that arrives late, an idempotent
 * destroy. The product emits no class of that name (a second machine beside `_state` is forbidden, pack REVUE-FINALE.md:42):
 * `_state` is the controller. These tests run the same script on the reference `LifecycleController` and `OwnershipJournal`
 * (helpers/t06-oracle.ts) and on a generated container, on both emitters, full and minimal, open and closed, and compare
 * what a user observes after each step: the state, how each promise ended, the code a resolve throws, which values were
 * disposed and in which order. The product state is read through `stateSnapshot()`, a public member of an observed build.
 */

const REASON = new Error('stop initializing');
const OTHER = new Error('another reason');
const BOOM = new Error('B failed');
const DISPOSE_A = new Error('A dispose failed');
const DISPOSE_B = new Error('B dispose failed');

/** What a promise did so far, labelled by a stable text: an error becomes its code, or the name of a known error. */
interface Watched {
  done: boolean;
  ok: boolean;
  error: unknown;
}

function watch(promise: Promise<unknown>): Watched {
  const watched: Watched = { done: false, ok: false, error: undefined };
  promise.then(
    () => {
      watched.done = true;
      watched.ok = true;
    },
    (error: unknown) => {
      watched.done = true;
      watched.error = error;
    },
  );
  return watched;
}

function describeError(error: unknown): string {
  if (error === REASON) return 'REASON';
  if (error === OTHER) return 'OTHER';
  if (error === BOOM) return 'BOOM';
  if (error === DISPOSE_A) return 'DISPOSE_A';
  if (error === DISPOSE_B) return 'DISPOSE_B';
  if (error instanceof Error) {
    const code: unknown = Reflect.get(error, 'code');
    return typeof code === 'string' ? code : error.name;
  }
  return String(error);
}

function outcome(watched: Watched): string {
  if (!watched.done) return 'pending';
  return watched.ok ? 'resolved' : `rejected:${describeError(watched.error)}`;
}

interface Subject {
  state(): string;
  initialize(signal?: AbortSignal): Promise<void>;
  destroy(): Promise<void>;
  /** The code `resolve(A)` throws, `''` when it answers. */
  resolveCode(): string;
  hold(...names: string[]): void;
  openAll(): void;
  fail(name: string, error: Error): void;
  /** The `dispose()` of the value of `name` records itself, then throws `error`. */
  failDispose(name: string, error: Error): void;
  disposed(): string[];
}

interface OracleSpec {
  name: string;
  deps?: readonly string[];
}

function oracleSubject(specs: readonly OracleSpec[]): Subject {
  const log: string[] = [];
  const gates = new Map<string, Deferred>();
  const failures = new Map<string, Error>();
  const disposeFailures = new Map<string, Error>();
  const journal = new OwnershipJournal();
  const life = new LifecycleController({
    assertParents: () => undefined,
    rollback: () => journal.close(),
    close: () => journal.close(),
  });
  const jobs: InitJob[] = specs.map((spec, index) => ({
    id: spec.name,
    dependencies: spec.deps ?? [],
    order: index,
    async run() {
      await (gates.get(spec.name)?.promise ?? Promise.resolve());
      const error = failures.get(spec.name);
      if (error !== undefined) throw error;
      journal.store(
        spec.name,
        {
          dispose: () => {
            log.push(spec.name);
            const failure = disposeFailures.get(spec.name);
            if (failure !== undefined) throw failure;
          },
        },
        specs.length - index,
        'owned',
      );
    },
  }));
  const track = (promise: Promise<void>): Promise<void> => {
    promise.catch(() => undefined);
    return promise;
  };
  return {
    state: () => life.state,
    initialize: (signal) => track(life.initialize(jobs, 1, signal)),
    destroy: () => track(life.destroy()),
    resolveCode() {
      try {
        life.assertReadable();
        return '';
      } catch (error) {
        return describeError(error);
      }
    },
    hold(...names) {
      for (const name of names) gates.set(name, deferred());
    },
    openAll() {
      for (const gate of gates.values()) gate.open();
    },
    fail: (name, error) => void failures.set(name, error),
    failDispose: (name, error) => void disposeFailures.set(name, error),
    disposed: () => [...log],
  };
}

function call(owner: object, name: string, ...args: unknown[]): unknown {
  const method = member(owner, name);
  if (method === undefined) throw new Error(`missing member ${name}`);
  return method(...args);
}

function promiseOf(value: unknown): Promise<void> {
  if (!(value instanceof Promise)) throw new Error('not a promise');
  value.catch(() => undefined);
  return value;
}

function productSubject(run: Run): Subject {
  return {
    state() {
      const snapshot = call(run.box, 'stateSnapshot');
      const state: unknown = typeof snapshot === 'object' && snapshot !== null ? Reflect.get(snapshot, 'state') : undefined;
      return String(state);
    },
    initialize: (signal) => promiseOf(run.start(signal === undefined ? undefined : { signal }).promise),
    destroy: () => promiseOf(call(run.box, 'destroy')),
    resolveCode() {
      try {
        call(run.box, 'resolve', run.token('A'));
        return '';
      } catch (error) {
        return describeError(error);
      }
    },
    hold: (...names) => run.ctl.hold(...names),
    openAll: () => run.ctl.openAll(),
    fail: (name, error) => run.ctl.failWith(name, error),
    failDispose: (name, error) => run.ctl.failDisposeWith(name, error),
    disposed: () => run.ctl.log.filter((entry) => entry.startsWith('dispose:')).map((entry) => entry.slice('dispose:'.length)),
  };
}

type Step = Record<string, unknown>;

async function settle(): Promise<void> {
  await tick();
  await tick();
}

function observe(subject: Subject, step: string, extra: Step = {}): Step {
  return { step, state: subject.state(), resolve: subject.resolveCode(), disposed: subject.disposed(), ...extra };
}

/** One script: it drives a subject, and answers what was observed after each step. */
type Script = (subject: Subject) => Promise<Step[]>;

const ONE: readonly Spec[] = [{ name: 'A', dispose: true }];
const TWO: readonly Spec[] = [{ name: 'A', dispose: true }, { name: 'B', deps: ['A'], dispose: true }];

const CANCEL: Script = async (subject) => {
  const steps: Step[] = [];
  subject.hold('A');
  steps.push(observe(subject, 'created'));
  const caller = new AbortController();
  const first = subject.initialize(caller.signal);
  const early = watch(first);
  await settle();
  steps.push(observe(subject, 'initializing', { first: outcome(early) }));
  const joined = subject.initialize();
  const same = subject.initialize(caller.signal);
  const conflict = watch(subject.initialize(new AbortController().signal));
  await settle();
  steps.push(observe(subject, 'joins', { identical: joined === first, sameSignalIdentical: same === first, conflict: outcome(conflict) }));
  caller.abort(REASON);
  await settle();
  steps.push(observe(subject, 'aborted', { first: outcome(early) }));
  const closing = watch(subject.destroy());
  await settle();
  steps.push(observe(subject, 'destroying while the factory is held', { destroy: outcome(closing) }));
  subject.openAll();
  await settle();
  steps.push(observe(subject, 'late resource released', { destroy: outcome(closing) }));
  const again = watch(subject.destroy());
  const afterwards = watch(subject.initialize());
  await settle();
  steps.push(observe(subject, 'after destroy', { destroyAgain: outcome(again), initialize: outcome(afterwards) }));
  return steps;
};

const LATE: Script = async (subject) => {
  const steps: Step[] = [];
  subject.hold('A');
  const caller = new AbortController();
  const first = watch(subject.initialize(caller.signal));
  await settle();
  caller.abort(REASON);
  await settle();
  steps.push(observe(subject, 'aborted', { first: outcome(first) }));
  subject.openAll();
  await settle();
  steps.push(observe(subject, 'late resource arrived', { first: outcome(first) }));
  const second = watch(subject.initialize());
  await settle();
  steps.push(observe(subject, 'initialize again', { second: outcome(second) }));
  const closing = watch(subject.destroy());
  await settle();
  steps.push(observe(subject, 'destroyed', { destroy: outcome(closing) }));
  return steps;
};

const DESTROY_TWICE: Script = async (subject) => {
  const steps: Step[] = [];
  subject.hold('A');
  watch(subject.initialize());
  await settle();
  const one = subject.destroy();
  const two = subject.destroy();
  const closing = watch(one);
  const closingAgain = watch(two);
  await settle();
  steps.push(observe(subject, 'two destroy calls while the factory is held', {
    identical: one === two,
    destroy: outcome(closing),
    destroyAgain: outcome(closingAgain),
  }));
  subject.openAll();
  await settle();
  steps.push(observe(subject, 'released', { destroy: outcome(closing), destroyAgain: outcome(closingAgain) }));
  const third = watch(subject.destroy());
  await settle();
  steps.push(observe(subject, 'a third destroy', { destroy: outcome(third) }));
  return steps;
};

const FAILURE: Script = async (subject) => {
  const steps: Step[] = [];
  subject.fail('B', BOOM);
  const first = watch(subject.initialize());
  await settle();
  steps.push(observe(subject, 'B failed', { first: outcome(first) }));
  const second = watch(subject.initialize());
  await settle();
  steps.push(observe(subject, 'initialize again', { second: outcome(second) }));
  const closing = watch(subject.destroy());
  await settle();
  steps.push(observe(subject, 'destroyed', { destroy: outcome(closing) }));
  return steps;
};

const READY: Script = async (subject) => {
  const steps: Step[] = [];
  steps.push(observe(subject, 'created'));
  const first = watch(subject.initialize());
  await settle();
  steps.push(observe(subject, 'ready', { first: outcome(first) }));
  const again = watch(subject.initialize());
  await settle();
  steps.push(observe(subject, 'initialize again', { again: outcome(again) }));
  const closing = watch(subject.destroy());
  await settle();
  steps.push(observe(subject, 'destroyed', { destroy: outcome(closing) }));
  return steps;
};

interface Row {
  title: string;
  specs: readonly Spec[];
  script: Script;
  /** What the reference machine does, step by step: a literal, so a script that observes nothing cannot agree. */
  expected: readonly Step[];
}

const ROWS: readonly Row[] = [
  {
    title: 'T06-C1 cancellation, joins and the late resource: abort rejects the caller with the reason, destroy waits for the held factory and closes its late value once',
    specs: ONE,
    script: CANCEL,
    expected: [
      { step: 'created', state: 'created', resolve: 'NEO_NOT_INITIALIZED', disposed: [] },
      { step: 'initializing', state: 'initializing', resolve: 'NEO_NOT_INITIALIZED', disposed: [], first: 'pending' },
      { step: 'joins', state: 'initializing', resolve: 'NEO_NOT_INITIALIZED', disposed: [], identical: true, sameSignalIdentical: true, conflict: 'rejected:NEO_INIT_OPTIONS_CONFLICT' },
      { step: 'aborted', state: 'cancelling', resolve: 'NEO_NOT_INITIALIZED', disposed: [], first: 'rejected:REASON' },
      { step: 'destroying while the factory is held', state: 'destroying', resolve: 'NEO_CONTAINER_DESTROYED', disposed: [], destroy: 'pending' },
      { step: 'late resource released', state: 'destroyed', resolve: 'NEO_CONTAINER_DESTROYED', disposed: ['A'], destroy: 'resolved' },
      { step: 'after destroy', state: 'destroyed', resolve: 'NEO_CONTAINER_DESTROYED', disposed: ['A'], destroyAgain: 'resolved', initialize: 'rejected:NEO_CONTAINER_DESTROYED' },
    ],
  },
  {
    title: 'T06-C1 a resource that arrives after the abort is closed by the rollback, once, and the container is failed with the reason',
    specs: ONE,
    script: LATE,
    expected: [
      { step: 'aborted', state: 'cancelling', resolve: 'NEO_NOT_INITIALIZED', disposed: [], first: 'rejected:REASON' },
      { step: 'late resource arrived', state: 'failed', resolve: 'NEO_CONTAINER_FAILED', disposed: ['A'], first: 'rejected:REASON' },
      { step: 'initialize again', state: 'failed', resolve: 'NEO_CONTAINER_FAILED', disposed: ['A'], second: 'rejected:REASON' },
      { step: 'destroyed', state: 'destroyed', resolve: 'NEO_CONTAINER_DESTROYED', disposed: ['A'], destroy: 'resolved' },
    ],
  },
  {
    title: 'T06-C1 destroy is idempotent: two calls answer the identical promise, the value is disposed once, a third call does nothing',
    specs: ONE,
    script: DESTROY_TWICE,
    expected: [
      { step: 'two destroy calls while the factory is held', state: 'destroying', resolve: 'NEO_CONTAINER_DESTROYED', disposed: [], identical: true, destroy: 'pending', destroyAgain: 'pending' },
      { step: 'released', state: 'destroyed', resolve: 'NEO_CONTAINER_DESTROYED', disposed: ['A'], destroy: 'resolved', destroyAgain: 'resolved' },
      { step: 'a third destroy', state: 'destroyed', resolve: 'NEO_CONTAINER_DESTROYED', disposed: ['A'], destroy: 'resolved' },
    ],
  },
  {
    title: 'T06-C1 a failed initialization rolls back what was built, keeps the error, and destroy then does not dispose it again',
    specs: TWO,
    script: FAILURE,
    expected: [
      { step: 'B failed', state: 'failed', resolve: 'NEO_CONTAINER_FAILED', disposed: ['A'], first: 'rejected:BOOM' },
      { step: 'initialize again', state: 'failed', resolve: 'NEO_CONTAINER_FAILED', disposed: ['A'], second: 'rejected:BOOM' },
      { step: 'destroyed', state: 'destroyed', resolve: 'NEO_CONTAINER_DESTROYED', disposed: ['A'], destroy: 'resolved' },
    ],
  },
  {
    title: 'T06-C1 a ready container answers a resolved initialize and is closed once by destroy',
    specs: ONE,
    script: READY,
    expected: [
      { step: 'created', state: 'created', resolve: 'NEO_NOT_INITIALIZED', disposed: [] },
      { step: 'ready', state: 'ready', resolve: '', disposed: [], first: 'resolved' },
      { step: 'initialize again', state: 'ready', resolve: '', disposed: [], again: 'resolved' },
      { step: 'destroyed', state: 'destroyed', resolve: 'NEO_CONTAINER_DESTROYED', disposed: ['A'], destroy: 'resolved' },
    ],
  },
];

/** An error and, for an aggregate, what it holds, by the labels of the errors of this file. */
function describeTree(error: unknown): string {
  if (error instanceof AggregateError) return `AggregateError[${error.errors.map(describeTree).join(',')}]`;
  return describeError(error);
}

/** The shape of a rejection: its class, its message, its cause, the errors an aggregate holds and the list `cleanupErrors`. */
function shapeOf(error: unknown): Step {
  if (!(error instanceof Error)) return { kind: String(error) };
  const cleanup: unknown = Reflect.get(error, 'cleanupErrors');
  return {
    kind: error instanceof AggregateError ? 'AggregateError' : 'Error',
    message: error.message,
    cause: describeTree(error.cause),
    errors: error instanceof AggregateError ? error.errors.map(describeTree) : null,
    cleanupErrors: Array.isArray(cleanup) ? cleanup.map(describeTree) : null,
  };
}

/** A built, B fails, and the `dispose()` of A throws during the rollback: the rejection holds both failures. */
const ROLLBACK_FAILS: Script = async (subject) => {
  const steps: Step[] = [];
  subject.fail('B', BOOM);
  subject.failDispose('A', DISPOSE_A);
  const first = watch(subject.initialize());
  await settle();
  steps.push(observe(subject, 'B failed and the rollback of A failed', { first: outcome(first), shape: shapeOf(first.error) }));
  const closing = watch(subject.destroy());
  await settle();
  steps.push(observe(subject, 'destroyed', { destroy: outcome(closing) }));
  return steps;
};

/** What every cell and the reference have in common after a rollback whose dispose throws; `first` and `shape` differ. */
const ROLLBACK_FAILS_STATE = { state: 'failed', resolve: 'NEO_CONTAINER_FAILED', disposed: ['A'] };

describe('T06 a failed initialization whose rollback also fails: the same state and disposal, a different error shape', () => {
  // pack implementation/topics/06.md:66: "conserver l'erreur originale comme cause dans les agrégats". The reference
  // controller rejects with `AggregateError([error, cleanup], ..., { cause: error })` (pack
  // implementation/src/integration/lifecycle-controller.ts:50). The product rejects with an `Error` whose message is the
  // original message, whose `cause` is the original error and whose `cleanupErrors` lists the errors of dispose
  // (LifecycleEmitter.ts, the catch of `_runInitialize`). Both keep the original error as the cause.
  it('T06-C1 rollback with a failing dispose: the reference rejects with an AggregateError of the error and the cleanup failure and its destroy rejects again, the state and the disposal are those of the product', async () => {
    const reference = await ROLLBACK_FAILS(oracleSubject(oracleSpecs(TWO)));
    expect(reference).toEqual([
      {
        step: 'B failed and the rollback of A failed',
        ...ROLLBACK_FAILS_STATE,
        first: 'rejected:AggregateError',
        shape: {
          kind: 'AggregateError',
          message: 'initialization and rollback failed',
          cause: 'BOOM',
          errors: ['BOOM', 'AggregateError[DISPOSE_A]'],
          cleanupErrors: null,
        },
      },
      // The journal of the reference caches its rejected close promise, so `destroy()` rejects once more with the same
      // cleanup failure (pack implementation/src/integration/ownership-journal.ts, `close`). The product reports a failure
      // once, to the `initialize()` that caused it, and its `destroy()` resolves without disposing A again.
      { step: 'destroyed', state: 'destroyed', resolve: 'NEO_CONTAINER_DESTROYED', disposed: ['A'], destroy: 'rejected:AggregateError' },
    ]);
  });

  for (const cell of MATRIX) {
    it(`T06-C1 rollback with a failing dispose: the product rejects with an Error that has the original error as cause and the dispose error in cleanupErrors, and ends in the same state as the reference (${label(cell)})`, async () => {
      await withRun(cell, TWO, { observation: true }, async (run) => {
        const generated = await ROLLBACK_FAILS(productSubject(run));
        expect(generated, label(cell)).toEqual([
          {
            step: 'B failed and the rollback of A failed',
            ...ROLLBACK_FAILS_STATE,
            first: 'rejected:Error',
            shape: { kind: 'Error', message: 'B failed', cause: 'BOOM', errors: null, cleanupErrors: ['DISPOSE_A'] },
          },
          { step: 'destroyed', state: 'destroyed', resolve: 'NEO_CONTAINER_DESTROYED', disposed: ['A'], destroy: 'resolved' },
        ]);
      });
    });
  }
});

describe('T06 the product error of a rollback with several failing disposers, pinned', () => {
  const THREE: readonly Spec[] = [
    { name: 'A', dispose: true },
    { name: 'B', deps: ['A'], dispose: true },
    { name: 'C', deps: ['B'], dispose: true },
  ];
  // pack implementation/topics/06.md:66: the original error stays the cause, and nothing is lost. A and B are built, C
  // fails, both disposers throw: the rejection is an `Error` with the message of C's failure, `cause` is that error,
  // `cleanupErrors` has the two dispose errors, last created first, and both disposers ran.
  for (const cell of MATRIX) {
    it(`T06-C1 rollback of two failing disposers: the rejection keeps the original error as its cause, lists both dispose errors last created first, and every dispose was attempted (${label(cell)})`, async () => {
      const failed = new Error('C failed');
      await withRun(cell, THREE, { observation: true }, async (run) => {
        run.ctl.failWith('C', failed);
        run.ctl.failDisposeWith('A', DISPOSE_A);
        run.ctl.failDisposeWith('B', DISPOSE_B);
        const settled = await run.start().settled;
        expect(settled.ok).toBe(false);
        const error = settled.error;
        if (!(error instanceof Error)) throw new Error('the rejection is not an Error');
        expect(error.message).toBe('C failed');
        expect(error.cause, 'the original error object').toBe(failed);
        expect(Reflect.get(error, 'cleanupErrors'), 'every dispose error, last created first').toEqual([DISPOSE_B, DISPOSE_A]);
        expect(run.ctl.log.filter((entry) => entry.startsWith('dispose:')), 'both disposers ran').toEqual(['dispose:B', 'dispose:A']);
        expect(productSubject(run).state()).toBe('failed');
      });
    });
  }
});

/** The call that no signal can cancel, while a destroy begins: the one place where the two machines differ on purpose. */
const DESTROY_DURING_INITIALIZE: Script = async (subject) => {
  subject.hold('A');
  const first = watch(subject.initialize());
  await settle();
  const closing = watch(subject.destroy());
  subject.openAll();
  await settle();
  return [observe(subject, 'destroyed during the initialization', { first: outcome(first), destroy: outcome(closing) })];
};

function oracleSpecs(specs: readonly Spec[]): OracleSpec[] {
  return specs.map((spec) => ({ name: spec.name, deps: spec.deps ?? [] }));
}

describe('T06 the generated state machine matches the reference LifecycleController', () => {
  for (const row of ROWS) {
    it(`${row.title} (the reference machine)`, async () => {
      const reference = await row.script(oracleSubject(oracleSpecs(row.specs)));
      expect(reference).toEqual(row.expected);
    });
    for (const cell of MATRIX) {
      it(`${row.title} (${label(cell)})`, async () => {
        const reference = await row.script(oracleSubject(oracleSpecs(row.specs)));
        await withRun(cell, row.specs, { observation: true }, async (run) => {
          const generated = await row.script(productSubject(run));
          expect(generated).toEqual(reference);
          expect(generated).toEqual(row.expected);
        });
      });
    }
  }
});

describe('T06 the call without a signal during destroy, a difference with the reference machine, written down', () => {
  // contributing/release/qualification.md, topic 19 limits: with no signal from the caller, `destroy()` does not reject the call that
  // is running. It stops the steps that have not started, waits for the one that runs, closes its late value, and the call
  // resolves (T07-B07, packages/core/tests/generator/t07-initialisation-runtime.test.ts). The reference rejects it with
  // NEO_CONTAINER_DESTROYED. The state, the disposal and the destroy promise are the same.
  it('T06-C1 destroy while a call without a signal runs: the reference rejects the call, the product resolves it, and both end destroyed with the value closed once', async () => {
    const reference = await DESTROY_DURING_INITIALIZE(oracleSubject(oracleSpecs(ONE)));
    expect(reference).toEqual([
      { step: 'destroyed during the initialization', state: 'destroyed', resolve: 'NEO_CONTAINER_DESTROYED', disposed: ['A'], first: 'rejected:NEO_CONTAINER_DESTROYED', destroy: 'resolved' },
    ]);
    for (const cell of MATRIX) {
      await withRun(cell, ONE, { observation: true }, async (run) => {
        const generated = await DESTROY_DURING_INITIALIZE(productSubject(run));
        expect(generated, label(cell)).toEqual([
          { step: 'destroyed during the initialization', state: 'destroyed', resolve: 'NEO_CONTAINER_DESTROYED', disposed: ['A'], first: 'resolved', destroy: 'resolved' },
        ]);
      });
    }
  });
});

const SLOT = '(globalThis as { __t06c2: { log: string[]; shared: { dispose(): void }; boomSecond: Error; boomFourth: Error } }).__t06c2';

/** The C2 container: five owned or borrowed values, an alias, and an object that is both borrowed and returned by a factory. */
const BORROWED_SOURCE = `
  import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
  declare function defineBuilderConfig<T>(config: T): T;
  declare function useInterface<T>(): T;
  interface FirstPort { dispose(): void }
  interface SecondPort { dispose(): void }
  interface ThirdPort { dispose(): void }
  interface FourthPort { dispose(): void }
  interface SharedValue { dispose(): void }
  interface ViaFactory { dispose(): void }
  interface FirstAlias { dispose(): void }
  const firstPort = useInterface<FirstPort>();
  const secondPort = useInterface<SecondPort>();
  const thirdPort = useInterface<ThirdPort>();
  const fourthPort = useInterface<FourthPort>();
  const sharedValue = useInterface<SharedValue>();
  const viaFactory = useInterface<ViaFactory>();
  const firstAlias = useInterface<FirstAlias>();

  export const box = defineBuilderConfig({
    name: 'T06C2',
    injections: [
      { token: firstPort, useFactory: true, dependencies: [], provider: () => ({ dispose() { ${SLOT}.log.push('first'); } }) },
      { token: secondPort, useFactory: true, dependencies: [], provider: () => ({ dispose() { ${SLOT}.log.push('second'); throw ${SLOT}.boomSecond; } }) },
      { token: thirdPort, useFactory: true, dependencies: [], provider: () => ({ dispose() { ${SLOT}.log.push('third'); } }) },
      { token: sharedValue, useValue: ${SLOT}.shared },
      { token: viaFactory, useFactory: true, dependencies: [], provider: () => ${SLOT}.shared },
      { token: firstAlias, useExisting: firstPort },
      { token: fourthPort, useFactory: true, dependencies: [], provider: () => ({ dispose() { ${SLOT}.log.push('fourth'); throw ${SLOT}.boomFourth; } }) },
    ],
  });
`;

/** What the reference closeJournal does with the same entries, in the order the container creates them. */
async function referenceClose(): Promise<{ log: string[]; errors: unknown[]; shape: string }> {
  const log: string[] = [];
  const boomSecond = new Error('second dispose');
  const boomFourth = new Error('fourth dispose');
  const shared = { dispose: () => void log.push('shared') };
  const entry = (name: string, throws?: Error): CloseEntry => ({
    resource: { name },
    owned: true,
    dispose() {
      log.push(name);
      if (throws !== undefined) throw throws;
    },
  });
  const entries: CloseEntry[] = [
    entry('first'),
    entry('second', boomSecond),
    entry('third'),
    { resource: shared, owned: false, dispose: shared.dispose },
    { resource: shared, owned: true, dispose: shared.dispose },
    entry('fourth', boomFourth),
  ];
  try {
    await closeJournal(entries);
    return { log, errors: [], shape: 'closed' };
  } catch (error) {
    if (!(error instanceof AggregateError)) throw error;
    return { log, errors: error.errors, shape: 'AggregateError' };
  }
}

describe('T06 disposal order and the borrowed or owned outcome match the reference closeJournal', () => {
  for (const emitter of EMITTERS) {
    it(`T06-C2 an owned singleton is closed last-created first, a borrowed value and the object a factory returns again are never closed, an alias adds no entry, a failing dispose does not stop the others (${emitter})`, async () => {
      const reference = await referenceClose();
      const log: string[] = [];
      const boomSecond = new Error('second dispose');
      const boomFourth = new Error('fourth dispose');
      const shared = { dispose: () => void log.push('shared') };
      Reflect.set(globalThis, '__t06c2', { log, shared, boomSecond, boomFourth });
      try {
        const loaded = loadSource(BORROWED_SOURCE);
        const graph = loaded.graph('box');
        const box = loaded.open('box', { emitter }).container;
        for (const name of ['FirstPort', 'SecondPort', 'ThirdPort', 'SharedValue', 'ViaFactory', 'FirstAlias', 'FourthPort']) {
          box.resolve(loaded.token(graph, name));
        }
        let failure: unknown;
        try {
          await box.destroy();
        } catch (error) {
          failure = error;
        }
        expect(failure, 'destroy() reports the failures of dispose').toBeInstanceOf(AggregateError);
        if (!(failure instanceof AggregateError)) return;
        expect(log, 'every owned value is attempted, last created first, the shared object never').toEqual(reference.log);
        expect(log).toEqual(['fourth', 'third', 'second', 'first']);
        expect(failure.errors, 'the original errors are kept, in the order they happened').toEqual([boomFourth, boomSecond]);
        expect(failure.errors).toEqual(reference.errors);
        expect(reference.shape).toBe('AggregateError');
        await expect(box.destroy(), 'a second destroy has no effect').resolves.toBeUndefined();
        expect(log).toEqual(reference.log);
      } finally {
        Reflect.deleteProperty(globalThis, '__t06c2');
      }
    });
  }
});

