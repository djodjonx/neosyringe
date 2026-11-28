import { afterAll, describe, expect, it } from 'vitest';
import { loadPilotBundle, runSoak, soakScenario } from '../bench/lib/pilot-build.mjs';
import { buildPilot, disposePilotBuilds } from './helpers/pilot-http';

// Proof `scopes-soak` (implementation/REVUE-FINALE.md): 10000 create, initialize and destroy cycles of request scopes through a
// real Node server, in waves, alternating success, failure, abort and late resources, then the server is drained. The counts
// are the ones the scenario list alone gives. No clock is read. Needs a fresh `pnpm build`.

const CYCLES = 10_000;

afterAll(disposePilotBuilds);

describe('T12 scopes-soak', () => {
  it('T12-P17 the scenarios cycle through success, failure, abort and late resources', () => {
    const kinds = new Set(Array.from({ length: 8 }, (_, index) => soakScenario(index)));
    expect(kinds).toEqual(new Set(['ok', 'business-error', 'init-fail', 'hold-honour', 'late-resource']));
  });

  it('T12-P17 10000 cycles in waves keep exact owned and borrowed counts, no active scope and no listener after the drain', async () => {
    const { code } = await buildPilot({ observation: true });
    const entry = loadPilotBundle(code);
    const progress: number[] = [];
    const report = await runSoak(entry, { cycles: CYCLES, wave: 50, onWave: (done) => progress.push(done) });

    // Per 8 cycles: 5 build a transaction (2 ok, 1 business error, 2 late), 2 abort before it exists, 1 init failure.
    // 6 of the 8 end in an error the handler reports, 2 late transactions are built after the abort.
    expect(report).toEqual({
      cycles: 10_000,
      ownedBuilt: 6250,
      ownedDisposed: 6250,
      borrowedBuilt: 10_000,
      borrowedDisposed: 0,
      txLate: 2500,
      activeScopes: 0,
      listeners: 0,
      inFlight: 0,
      skipped: 0,
      reported: 7500,
      drained: { completed: true, pending: 0 },
    });
    expect(progress[0]).toBe(50);
    expect(progress.at(-1)).toBe(CYCLES);
    expect(progress).toHaveLength(200);
  }, 300_000);
});
