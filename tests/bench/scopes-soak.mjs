/**
 * Topic 12 scopes-soak bench. Not part of vitest and not part of `pnpm test`. Opt-in:
 *   pnpm bench:soak           (runs `node --expose-gc tests/bench/scopes-soak.mjs`)
 *
 * It builds the pilot of examples/production-http with the built plugin (observation on), then runs CYCLES create, initialize
 * and destroy cycles of request scopes through a real Node server, in waves, alternating success, failure, abort and late
 * resources, drains the server and compares the counts with what the list of scenarios gives. Between waves it takes the heap
 * after a forced GC. One heap value proves nothing: read the curve, taken at the same points of repeated runs.
 *
 * Env: NEOSYRINGE_SOAK_CYCLES (default 10000), NEOSYRINGE_SOAK_WAVES (concurrent requests per wave, default 50),
 *      NEOSYRINGE_SOAK_SAMPLES (memory samples, default 10), NEOSYRINGE_SOAK_OUT (a file that receives the whole report as JSON).
 * Output: JSON lines (`memory` rows, one `report` row). Exit 1 when the counts differ from the expected ones.
 */
import { writeFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { buildPilotBundle, disposePilotBuilds, expectedSoak, loadPilotBundle, runSoak } from './lib/pilot-build.mjs';

function intEnv(name, fallback) {
  const value = Number(process.env[name] || fallback);
  if (!Number.isInteger(value) || value < 1) throw new Error(`${name} attend un entier >= 1`);
  return value;
}

const cycles = intEnv('NEOSYRINGE_SOAK_CYCLES', 10_000);
const wave = intEnv('NEOSYRINGE_SOAK_WAVES', 50);
const samples = intEnv('NEOSYRINGE_SOAK_SAMPLES', 10);
const out = process.env.NEOSYRINGE_SOAK_OUT || '';
const every = Math.max(wave, Math.ceil(cycles / samples / wave) * wave);

function emit(row) {
  process.stdout.write(`${JSON.stringify(row)}\n`);
}

function heapAfterGc() {
  if (typeof globalThis.gc !== 'function') return undefined;
  globalThis.gc();
  globalThis.gc();
  return process.memoryUsage().heapUsed;
}

const memory = [];
try {
  const { code, warnings } = await buildPilotBundle({ observation: true });
  if (warnings.length > 0) throw new Error(`the pilot build warned: ${warnings.join(' | ')}`);
  const entry = loadPilotBundle(code);
  const baseline = heapAfterGc();
  const report = await runSoak(entry, {
    cycles,
    wave,
    onWave(done) {
      if (done % every !== 0 && done !== cycles) return;
      const heap = heapAfterGc();
      if (heap === undefined) return;
      const row = { kind: 'memory', cycles: done, heapUsedBytes: heap };
      memory.push(row);
      emit(row);
    },
  });
  const expected = expectedSoak(cycles);
  const same = isDeepStrictEqual(report, expected);
  const row = {
    kind: 'report',
    node: process.version,
    gc: typeof globalThis.gc === 'function',
    wave,
    baselineHeapBytes: baseline,
    report,
    expected,
    same,
  };
  emit(row);
  if (out) writeFileSync(out, `${JSON.stringify({ ...row, memory }, null, 2)}\n`);
  if (!same) process.exitCode = 1;
} finally {
  disposePilotBuilds();
}
