// Pilot budget. Same rule as performance-budget: a median regresses only when it is both relatively and absolutely outside the noise.
import { distribution } from './performance-budget.mjs';

const METRICS = [
  ['cpuMsPerRequest', (run) => (run.cpuUserMs + run.cpuSystemMs) / run.requests],
  ['allocatedBytesPerRequest', (run) => run.allocatedBytesPerRequest],
  ['latencyP50', (run) => run.latencyMs.p50],
  ['latencyP95', (run) => run.latencyMs.p95],
  ['latencyP99', (run) => run.latencyMs.p99],
  // Higher throughput is better, so the compared value is its inverse.
  ['throughputInverse', (run) => 1 / run.throughputPerSecond],
];

function compareMetric(baseline, candidate) {
  const ratio = candidate.median / baseline.median;
  const noise = 2 * (baseline.mad + candidate.mad);
  const delta = candidate.median - baseline.median;
  if (ratio > 1.1 && delta > noise) return { verdict: 'fail', ratio, noise };
  if (noise > baseline.median * 0.1) return { verdict: 'inconclusive', ratio, noise };
  return { verdict: 'pass', ratio, noise };
}

export function comparePilotRuns(baseline, candidate) {
  return METRICS.map(([name, pick]) => ({ name, ...compareMetric(distribution(baseline.map(pick)), distribution(candidate.map(pick))) }));
}
