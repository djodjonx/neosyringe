// CI budget. A median regresses only when it is both relatively and absolutely outside the noise.
function median(sorted) {
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function distribution(samples) {
  if (samples.length < 5 || samples.some((value) => !Number.isFinite(value) || value <= 0)) {
    throw new Error('five positive process medians required');
  }
  const sorted = [...samples].sort((a, b) => a - b);
  const center = median(sorted);
  return {
    median: center,
    mad: median(sorted.map((value) => Math.abs(value - center)).sort((a, b) => a - b)),
    samples: [...samples],
  };
}

export function compareBudget(baseline, candidate, row) {
  const ratio = candidate.median / baseline.median;
  const noise = 2 * (baseline.mad + candidate.mad);
  const delta = candidate.median - baseline.median;
  if (ratio > 1.1 && delta > noise) return { verdict: ratio > limitOf(row) ? 'fail' : 'residual', ratio, noise };
  if (noise > baseline.median * 0.1) return { verdict: 'inconclusive', ratio, noise };
  return { verdict: 'pass', ratio, noise };
}

export function caseKey(item) {
  return `${item.shape}|${item.profile}|${item.mode}|${item.size}`;
}

// k is compared per case below: an errored case has no k.
function comparableParams(params) {
  const rest = { ...params };
  delete rest.k;
  return JSON.stringify(rest);
}

function assertBatchK(baseline, candidate) {
  const left = baseline.params?.k ?? {};
  const right = candidate.params?.k ?? {};
  const measured = new Map((baseline.cases ?? []).filter((item) => !item.error).map((item) => [caseKey(item), item]));
  for (const item of candidate.cases ?? []) {
    const key = caseKey(item);
    if (item.error || !measured.has(key)) continue;
    if (JSON.stringify(left[key]) !== JSON.stringify(right[key])) throw new Error(`params mismatch: k ${key}`);
  }
}

function assertEnvironment(baseline, candidate) {
  if (baseline.environment.node !== candidate.environment.node) throw new Error('environment mismatch: node');
  if (baseline.environment.typescript !== candidate.environment.typescript) {
    throw new Error('environment mismatch: typescript');
  }
  if (baseline.environment.cpu !== candidate.environment.cpu) throw new Error('environment mismatch: cpu');
  if (baseline.environment.flags !== candidate.environment.flags) throw new Error('environment mismatch: flags');
  if (comparableParams(baseline.params) !== comparableParams(candidate.params)) throw new Error('params mismatch');
}

function assertMetric(name, metric, size) {
  const processes = metric.processes ?? [];
  const short = processes.some((row) => !Array.isArray(row) || row.length < 7);
  // Sizes 1000 and 5000 keep one group of 7 parent compiles. A 5×7 rebuild is too slow.
  if (name === 'build' && size >= 1000) {
    if (processes.length < 1 || short) throw new Error('at least 7 samples per process and 5 processes required');
    return;
  }
  if (processes.length < 5) throw new Error('at least 7 samples per process and 5 processes required');
  // import runs once per process: the module cache blocks a second sample.
  if (name === 'import') return;
  if (short) throw new Error('at least 7 samples per process and 5 processes required');
}

export function assertReport(baseline, candidate) {
  if ((baseline.cases ?? []).length === 0 && (candidate.cases ?? []).length === 0) {
    throw new Error('report has no case');
  }
  assertEnvironment(baseline, candidate);
  assertBatchK(baseline, candidate);
  const names = [];
  for (const report of [baseline, candidate]) {
    for (const item of report.cases ?? []) {
      if (item.error) continue;
      for (const [name, metric] of Object.entries(item.metrics ?? {})) {
        assertMetric(name, metric, item.size);
        names.push(name);
      }
    }
  }
  return names;
}

// Residual limit, user decision of 2026-12-14: this row may reach the cap. It is printed residual, never pass.
export const RESIDUAL = Object.freeze({ metric: 'import', profile: 'minimal', size: 10, cap: 1.2 });

function limitOf(row) {
  const hit = row?.metric === RESIDUAL.metric && row.profile === RESIDUAL.profile && Number(row.size) === RESIDUAL.size;
  return hit ? RESIDUAL.cap : 1.1;
}

// The gate list. This module is cited by line in contributing/benchmarks/runtime-cost.md: new code goes below.
import { assertGating } from './performance-plan.mjs';

/**
 * Splits `--gate <a,b>` off the arguments of the budget CLI. It must come last, after the four required
 * arguments and `--strict`. Without it every metric gates. A row of a metric outside the list is marked
 * `(not gating)` and never moves the summary. Case rows (metric `-`) always gate.
 */
export function parseGate(argv) {
  const at = argv.indexOf('--gate');
  const all = { error: undefined, gates: () => true, label: (verdict) => verdict };
  if (at < 4 || at + 2 !== argv.length) return { args: argv, gating: all };
  let names;
  try {
    names = argv[at + 1].split(',');
    assertGating(names);
  } catch (error) {
    return { args: argv.slice(0, at), gating: { ...all, error: error instanceof Error ? error.message : String(error) } };
  }
  const gates = (metric) => metric === '-' || names.includes(metric);
  return { args: argv.slice(0, at), gating: { error: undefined, gates, label: (verdict, metric) => (gates(metric) ? verdict : `${verdict} (not gating)`) } };
}
