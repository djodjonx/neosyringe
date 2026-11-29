/**
 * Topic 12 pilot cost bench. Not part of vitest and not part of `pnpm test`. Opt-in:
 *   pnpm bench:pilot          (runs `node --expose-gc tests/bench/pilot-cost.mjs`)
 *
 * The pilot of examples/production-http, once built by the container and once assembled by hand (same classes, same mock
 * I/O, same cleanup), on a real Node server. Before anything is sampled, both are run through the scripted scenario and must
 * give the same replies, errors and resource counts as tests/e2e/fixtures/production-http.expected.json. Each variant is
 * measured without I/O delay first (the cost of the wiring) and then with a delay in the mock database (the effect on a
 * request). Every latency is one request: the percentiles are taken over the requests, never over the mean of batches.
 * The pilot is a synthetic, representative application, not a production one; no number here is a claim about one.
 *
 * Env: NEOSYRINGE_PILOT_REQUESTS (measured requests per run, default 2000), NEOSYRINGE_PILOT_WARMUP (default 200),
 *      NEOSYRINGE_PILOT_CONCURRENCY (default 16), NEOSYRINGE_PILOT_IO_MS (delay of the mock database, default 2),
 *      NEOSYRINGE_PILOT_REPEATS (runs per variant and phase, default 3).
 * Allocation is a separate untimed phase of 500 requests. HeapProfiler samples at interval 1024 and
 * includes objects collected by a major or a minor GC. The row field is allocatedBytesPerRequest.
 * Output: JSON lines, one per run.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { Agent } from 'node:http';
import { Session } from 'node:inspector/promises';
import {
  buildPilotBundle,
  call,
  disposePilotBuilds,
  latencySummary,
  loadPilotBundle,
  measureVariants,
  verifyVariantResults,
} from './lib/pilot-build.mjs';

function intEnv(name, fallback) {
  const value = Number(process.env[name] || fallback);
  if (!Number.isInteger(value) || value < 0) throw new Error(`${name} attend un entier >= 0`);
  return value;
}

const requests = intEnv('NEOSYRINGE_PILOT_REQUESTS', 2000);
const warmup = intEnv('NEOSYRINGE_PILOT_WARMUP', 200);
const concurrency = Math.max(1, intEnv('NEOSYRINGE_PILOT_CONCURRENCY', 16));
const ioMs = intEnv('NEOSYRINGE_PILOT_IO_MS', 2);
const repeats = Math.max(1, intEnv('NEOSYRINGE_PILOT_REPEATS', 3));
const expectedFile = path.join(path.dirname(fileURLToPath(import.meta.url)), '../e2e/fixtures/production-http.expected.json');

function emit(row) {
  process.stdout.write(`${JSON.stringify(row)}\n`);
}

function heapAfterGc() {
  if (typeof globalThis.gc !== 'function') return undefined;
  globalThis.gc();
  globalThis.gc();
  return process.memoryUsage().heapUsed;
}

const settings = { observation: false };
const allocationRequests = 500;

/** Untimed. One fresh module, 500 requests, sampled allocations divided by those requests. */
async function measureAllocation(code, variant) {
  const entry = loadPilotBundle(code);
  const pilot = await entry[variant.start]({ report: () => {}, record: false });
  const agent = new Agent({ keepAlive: true, maxSockets: concurrency });
  const session = new Session();
  session.connect();
  let counter = 0;
  const one = async () => {
    const id = `a${counter++}`;
    const outcome = await call(agent, pilot.port, { 'x-request-id': id, 'x-tenant': `t${counter % 5}`, 'x-scenario': 'ok' }).done;
    if (outcome instanceof Error || outcome.status !== 200) {
      throw new Error(`the allocation phase answered ${outcome instanceof Error ? outcome.message : outcome.status}`);
    }
  };
  try {
    await session.post('HeapProfiler.startSampling', {
      samplingInterval: 1024,
      includeObjectsCollectedByMajorGC: true,
      includeObjectsCollectedByMinorGC: true,
    });
    let left = allocationRequests;
    await Promise.all(Array.from({ length: Math.min(concurrency, allocationRequests) }, async () => {
      while (left > 0) {
        left -= 1;
        await one();
      }
    }));
    const sampled = await session.post('HeapProfiler.stopSampling');
    const samples = sampled.profile?.samples;
    if (!Array.isArray(samples)) throw new Error('HeapProfiler.stopSampling returned no samples');
    const bytes = samples.reduce((sum, sample) => sum + sample.size, 0);
    return bytes / allocationRequests;
  } finally {
    session.disconnect();
    agent.destroy();
    await pilot.shutdown({ deadline: new AbortController().signal });
  }
}

/** One run: a fresh module, start (cold), warm-up, measured requests, shutdown. */
async function runOnce(code, variant, io) {
  const entry = loadPilotBundle(code);
  const startedAt = performance.now();
  const pilot = await entry[variant.start]({ report: () => {}, record: false });
  const startupMs = performance.now() - startedAt;
  if (io) pilot.ports.latency = () => new Promise((resolve) => setTimeout(resolve, ioMs));
  const agent = new Agent({ keepAlive: true, maxSockets: concurrency });
  let counter = 0;
  const one = async () => {
    const id = `b${counter++}`;
    const began = performance.now();
    const outcome = await call(agent, pilot.port, { 'x-request-id': id, 'x-tenant': `t${counter % 5}`, 'x-scenario': 'ok' }).done;
    if (outcome instanceof Error || outcome.status !== 200) throw new Error(`the pilot answered ${outcome instanceof Error ? outcome.message : outcome.status}`);
    return performance.now() - began;
  };
  const batch = async (count) => {
    const latencies = [];
    let left = count;
    await Promise.all(Array.from({ length: Math.min(concurrency, count) }, async () => {
      while (left > 0) {
        left -= 1;
        latencies.push(await one());
      }
    }));
    return latencies;
  };
  try {
    const cold = warmup > 0 ? await one() : undefined;
    await batch(Math.max(0, warmup - 1));
    const heapBefore = heapAfterGc();
    const cpuBefore = process.cpuUsage();
    const began = performance.now();
    const latencies = await batch(requests);
    const elapsedMs = performance.now() - began;
    const cpu = process.cpuUsage(cpuBefore);
    const heapAfter = heapAfterGc();
    return { startupMs, coldFirstRequestMs: cold, elapsedMs, cpu, heapBefore, heapAfter, latencies, pilot, agent };
  } catch (error) {
    agent.destroy();
    await pilot.shutdown({ deadline: new AbortController().signal });
    throw error;
  }
}

const variants = [
  { name: 'di', start: 'start' },
  { name: 'manual', start: 'startManual' },
];

try {
  const { code, warnings } = await buildPilotBundle(settings);
  if (warnings.length > 0) throw new Error(`the pilot build warned: ${warnings.join(' | ')}`);
  const expected = JSON.parse(readFileSync(expectedFile, 'utf8'));
  const verified = async () => {
    const report = await loadPilotBundle(code).run();
    verifyVariantResults(report.di, report.manual);
    if (!isDeepStrictEqual(report, expected)) throw new Error('the scripted run differs from tests/e2e/fixtures/production-http.expected.json');
  };
  const rows = await measureVariants(variants, {
    verify: verified,
    async sample(variant) {
      const runs = [];
      for (let repeat = 0; repeat < repeats; repeat += 1) {
        const allocatedBytesPerRequest = await measureAllocation(code, variant);
        for (const io of [false, true]) {
          const run = await runOnce(code, variant, io);
          const { agent, pilot } = run;
          agent.destroy();
          const shutdownAt = performance.now();
          await pilot.shutdown({ deadline: new AbortController().signal });
          const shutdownMs = performance.now() - shutdownAt;
          runs.push({
            io: io ? `${ioMs}ms mock database delay` : 'no delay',
            repeat,
            requests,
            concurrency,
            startupMs: run.startupMs,
            coldFirstRequestMs: run.coldFirstRequestMs,
            shutdownMs,
            throughputPerSecond: requests / (run.elapsedMs / 1000),
            latencyMs: latencySummary(run.latencies),
            cpuUserMs: run.cpu.user / 1000,
            cpuSystemMs: run.cpu.system / 1000,
            heapDeltaBytes: run.heapBefore === undefined || run.heapAfter === undefined ? undefined : run.heapAfter - run.heapBefore,
            allocatedBytesPerRequest,
          });
        }
      }
      return { runs };
    },
  });
  for (const row of rows) for (const run of row.runs) emit({ kind: 'pilot-cost', variant: row.name, node: process.version, ...run });
} finally {
  disposePilotBuilds();
}
