// The size budget: bytes of generated code per service. Used by scripts/ci/size-budget.mjs and tests/ci/size-budget.test.ts.
// The numbers behind each budget are in contributing/benchmarks/size-budget.md.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

// Bytes per service of the minified module, shape flat, mode open, sizes 100 and 1000.
// Measured on the one-member minimal change (base f6886be, 2026-12-17), esbuild 0.27.2: full 385.15, minimal 366.15. Do not raise it.
// An esbuild bump records new numbers, here and in the document.
export const SIZE_BUDGET = Object.freeze({ full: 385.15, minimal: 366.15 });

export const SIZE_PROFILES = Object.freeze(['full', 'minimal']);
export const SIZE_POINTS = Object.freeze([100, 1000]);
// The module text embeds the resolve count: it is fixed, so the bytes do not follow the caller.
const RESOLVE_COUNT = '1000';

/** The case key of the bench report (`caseKey` in tests/bench/runtime-cost.mjs), shape flat, mode open. */
export function sizeCaseKey(profile, size) {
  return `flat|${profile}|open|${size}`;
}

/**
 * The environment of the size bench: the caller's NEOSYRINGE_BENCH_* settings are dropped (the generator
 * settings, the observation axis, the broken case, the core root and the rest), every input that moves the bytes is fixed.
 */
export function sizeBenchEnv(inherited, reportPath) {
  const env = { ...inherited };
  for (const name of Object.keys(env)) if (name.startsWith('NEOSYRINGE_BENCH_')) delete env[name];
  return {
    ...env,
    NEOSYRINGE_BENCH_SIZES: SIZE_POINTS.join(','),
    NEOSYRINGE_BENCH_SHAPES: 'flat',
    NEOSYRINGE_BENCH_MODES: 'open',
    NEOSYRINGE_BENCH_PROFILES: SIZE_PROFILES.join(','),
    NEOSYRINGE_BENCH_RESOLVE_COUNT: RESOLVE_COUNT,
    NEOSYRINGE_BENCH_SIZE_ONLY: '1',
    NEOSYRINGE_BENCH_REPORT: reportPath,
  };
}

/** Runs the size-only bench of this checkout and returns its report, or throws with the reason. */
export function runSizeBench() {
  const dir = mkdtempSync(path.join(tmpdir(), 'size-budget-'));
  try {
    const reportPath = path.join(dir, 'report.json');
    const run = spawnSync(process.execPath, [path.join(root, 'tests/bench/runtime-cost.mjs')], {
      encoding: 'utf8',
      cwd: root,
      env: sizeBenchEnv(process.env, reportPath),
    });
    try {
      return JSON.parse(readFileSync(reportPath, 'utf8'));
    } catch {
      throw new Error(`the size bench wrote no report (exit ${run.status}): ${(run.stderr || run.stdout || '').trim()}`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function minOf(report, profile, size) {
  const found = report.cases.find((item) => item?.shape === 'flat' && item.profile === profile && item.mode === 'open'
    && item.size === size && item.observation === undefined);
  if (!found || found.error !== undefined) return undefined;
  const min = found.module?.min;
  return typeof min === 'number' && Number.isFinite(min) ? min : undefined;
}

/** (module.min at 1000 - module.min at 100) / 900, in bytes per service, to 2 decimals. */
export function bytesPerService(small, large) {
  const [lo, hi] = SIZE_POINTS;
  return Math.round(((large - small) / (hi - lo)) * 100) / 100;
}

/**
 * Reads the four expected cases of a bench report. Returns the bytes per service of each profile, or the
 * keys of the cases that are absent, in error or without a finite `module.min`.
 */
export function measureReport(report) {
  if (typeof report !== 'object' || report === null || !Array.isArray(report.cases)) {
    throw new Error('the report has no cases array');
  }
  const measured = {};
  const missing = [];
  for (const profile of SIZE_PROFILES) {
    const [lo, hi] = SIZE_POINTS;
    const small = minOf(report, profile, lo);
    const large = minOf(report, profile, hi);
    if (small === undefined) missing.push(sizeCaseKey(profile, lo));
    if (large === undefined) missing.push(sizeCaseKey(profile, hi));
    if (small !== undefined && large !== undefined) measured[profile] = bytesPerService(small, large);
  }
  return { measured, missing };
}

const hundredths = (value) => Math.round(value * 100);
const text = (cents) => (cents / 100).toFixed(2);

/** One row per profile: `<profile> measured=<x> budget=<y> diff=<x-y>`, plus `record=<x>` when below. */
export function compareSize(measured, budget) {
  let failed = false;
  const lines = SIZE_PROFILES.map((profile) => {
    const got = hundredths(measured[profile]);
    const limit = hundredths(budget[profile]);
    if (got > limit) failed = true;
    const record = got < limit ? ` record=${text(got)}` : '';
    return `${profile} measured=${text(got)} budget=${text(limit)} diff=${text(got - limit)}${record}`;
  });
  return { failed, lines };
}

/** The measure of each profile written in the document: rows `| profile | min at 100 | min at 1000 | bytes per service |`. */
export function documentedMeasure(markdown) {
  const found = {};
  for (const line of markdown.split('\n')) {
    const row = /^\|\s*(full|minimal)\s*\|\s*\d+\s*\|\s*\d+\s*\|\s*(\d+(?:\.\d+)?)\s*\|\s*$/.exec(line);
    if (row) found[row[1]] = Number(row[2]);
  }
  return found;
}

/** The profiles whose budget is above the measure the document records, or has none. Empty when the budget is sound. */
export function budgetProblems(budget, markdown) {
  const documented = documentedMeasure(markdown);
  const problems = [];
  for (const profile of SIZE_PROFILES) {
    const measure = documented[profile];
    if (measure === undefined) problems.push(`${profile}: no documented measure`);
    else if (hundredths(budget[profile]) > hundredths(measure)) {
      problems.push(`${profile}: budget=${text(hundredths(budget[profile]))} above the documented measure=${text(hundredths(measure))}`);
    }
  }
  return problems;
}
