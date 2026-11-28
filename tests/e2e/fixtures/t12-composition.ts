import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';

// The graph of the topic 12 `integration-composition` proof: scope inputs, an alias, resolveMany, a bounded concurrent
// initialization, a `useContainer` parent and disposal, in one program. tests/e2e/t12-integration-composition.test.ts reads
// this file as text, sets the three lines it varies (the profile, the concurrency, the closed roots), compiles it with the
// real plugin and drives it. The services keep their own tags and report to `probe`, which the test reads.

export interface Probe {
  log: string[];
  /** The gates of the two async factories: the test fills them and opens them. */
  saved: Promise<void>[];
  counts: Record<string, number>;
}

export const probe: Probe = { log: [], saved: [], counts: {} };

interface Req { id: string }
interface Lim { n: number }
interface IC { tag: string; dispose(): void }
interface ID { tag: string; dispose(): void }
interface ITwin { tag: string }

const bump = (key: string): void => {
  probe.counts[key] = (probe.counts[key] ?? 0) + 1;
  probe.log.push(key);
};
const enter = (): void => {
  const running = (probe.counts.active ?? 0) + 1;
  probe.counts.active = running;
  probe.counts.peak = Math.max(probe.counts.peak ?? 0, running);
};
const leave = (): void => {
  probe.counts.active = (probe.counts.active ?? 0) - 1;
};

export const req = useInterface<Req>();
export const lim = useInterface<Lim>();
export const c = useInterface<IC>();
export const d = useInterface<ID>();
export const twin = useInterface<ITwin>();

export class Base {
  readonly tag = 'Base';

  constructor() {
    bump('build:Base');
  }

  dispose(): void {
    bump('dispose:Base');
  }
}

export class A {
  readonly tag: string;

  constructor(readonly req: Req, readonly base: Base) {
    bump('build:A');
    this.tag = `A[${req.id}]`;
  }

  dispose(): void {
    bump('dispose:A');
  }
}

export class B {
  readonly tag: string;

  constructor(readonly a: A, readonly lim: Lim) {
    bump('build:B');
    this.tag = `B[${lim.n},${a.tag}]`;
  }

  dispose(): void {
    bump('dispose:B');
  }
}

export class E {
  readonly tag: string;

  constructor(readonly lim: Lim) {
    bump('build:E');
    this.tag = `E[${lim.n}]`;
  }

  dispose(): void {
    bump('dispose:E');
  }
}

export const parent = defineBuilderConfig({
  name: 'Parent',
  injections: [{ token: Base }],
});

export const box = defineBuilderConfig({
  name: 'Box',
  runtime: { profile: 'full' },
  useContainer: parent,
  scopeInputs: [req, lim],
  initialization: { concurrency: 1 },
  // CLOSED-ROOTS
  injections: [
    { token: A },
    { token: B },
    { token: E },
    {
      token: c,
      useFactory: true,
      dependencies: [],
      provider: async (): Promise<IC> => {
        enter();
        try {
          await probe.saved[0];
          bump('build:c');
          return { tag: 'c', dispose: () => bump('dispose:c') };
        } finally {
          leave();
        }
      },
    },
    {
      token: d,
      useFactory: true,
      dependencies: [B],
      provider: async (context): Promise<ID> => {
        enter();
        try {
          await probe.saved[1];
          bump('build:d');
          return { tag: `d[${context.resolve(B).tag}]`, dispose: () => bump('dispose:d') };
        } finally {
          leave();
        }
      },
    },
    { token: twin, useExisting: B },
  ],
});
