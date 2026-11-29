// Pilot budget. Same rule as performance-budget, one group at a time: variant and io are not one mixture.
import { compareBudget, distribution } from './performance-budget.mjs';

const METRICS = [
  ['cpuMsPerRequest', (run) => (run.cpuUserMs + run.cpuSystemMs) / run.requests],
  ['allocatedBytesPerRequest', (run) => run.allocatedBytesPerRequest],
  ['latencyP50', (run) => run.latencyMs.p50],
  ['latencyP95', (run) => run.latencyMs.p95],
  ['latencyP99', (run) => run.latencyMs.p99],
  // Higher throughput is better, so the compared value is its inverse.
  ['throughputInverse', (run) => 1 / run.throughputPerSecond],
];

function groupKey(run) {
  return `${run.variant ?? ''}\0${run.io ?? ''}`;
}

function groupsOf(runs) {
  const groups = new Map();
  for (const run of runs) {
    const key = groupKey(run);
    const list = groups.get(key);
    if (list) list.push(run);
    else groups.set(key, [run]);
  }
  return groups;
}

/** Every row of a side carries the same `node`. A missing field is a value too: both sides must agree. */
function nodeOf(runs) {
  const values = new Set(runs.map((run) => run.node));
  if (values.size !== 1) throw new Error('environment mismatch: node');
  return [...values][0];
}

export function comparePilotRuns(baseline, candidate) {
  if (nodeOf(baseline) !== nodeOf(candidate)) throw new Error('environment mismatch: node');
  const left = groupsOf(baseline);
  const right = groupsOf(candidate);
  const keys = [...new Set([...left.keys(), ...right.keys()])].sort();
  const rows = [];
  for (const key of keys) {
    const base = left.get(key);
    const cand = right.get(key);
    if (base === undefined || cand === undefined) throw new Error(`group on one side only: ${key}`);
    const split = key.split('\0');
    const variant = split[0] === '' ? undefined : split[0];
    const io = split[1] === '' ? undefined : split[1];
    for (const [name, pick] of METRICS) {
      rows.push({
        name,
        variant,
        io,
        ...compareBudget(distribution(base.map(pick)), distribution(cand.map(pick))),
      });
    }
  }
  return rows;
}
