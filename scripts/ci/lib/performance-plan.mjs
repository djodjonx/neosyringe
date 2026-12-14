import { readFileSync } from 'node:fs';
import path from 'node:path';

const SHA = /^[a-f0-9]{40}$/;
const HEX = /^[a-f0-9]{64}$/;
const metrics = ['import', 'create', 'createScope', 'initialize', 'destroy', 'cold-resolve', 'warm-resolve', 'heapAfterGc', 'build'];

function uniqueList(value, accepts, label) {
  if (!Array.isArray(value) || !value.length || new Set(value).size !== value.length || !value.every(accepts)) {
    throw new Error(`invalid performance ${label}`);
  }
}

/** The plan file of a run: the release gate plan with `--gate`, else the full plan. */
export function planFileOf(argv, root) {
  return path.join(root, 'scripts/ci', argv.includes('--gate') ? 'release-gate-plan.json' : 'performance-plan.json');
}

/** A gating list is non-empty, free of duplicates and names only known metrics. */
export function assertGating(list) {
  uniqueList(list, name => metrics.includes(name), 'gating');
}

export function readPerformancePlan(file) {
  const plan = JSON.parse(readFileSync(file, 'utf8'));
  if (plan.schemaVersion !== 1 || !Number.isInteger(plan.processes) || plan.processes < 5 || !Number.isInteger(plan.samples) || plan.samples < 7) {
    throw new Error('performance plan requires schema 1, at least 5 processes and 7 samples');
  }
  if ('gating' in plan) assertGating(plan.gating);
  if (!Array.isArray(plan.groups) || !plan.groups.length) throw new Error('performance plan has no groups');
  const ids = new Set();
  for (const group of plan.groups) {
    if (!/^[a-z0-9-]+$/.test(group.id) || ids.has(group.id) || !SHA.test(group.baselineSha)) throw new Error('invalid performance group identity');
    ids.add(group.id);
    uniqueList(group.sizes, size => Number.isInteger(size) && size > 0, 'sizes');
    uniqueList(group.shapes, shape => ['flat', 'chain', 'diamond', 'multi', 'parent'].includes(shape), 'shapes');
    uniqueList(group.profiles, profile => ['full', 'minimal'].includes(profile), 'profiles');
    uniqueList(group.modes, mode => ['open', 'closed'].includes(mode), 'modes');
  }
  return plan;
}

export function groupEnvironment(plan, group) {
  return {
    NEOSYRINGE_BENCH_SIZES: group.sizes.join(','),
    NEOSYRINGE_BENCH_SHAPES: group.shapes.join(','),
    NEOSYRINGE_BENCH_PROFILES: group.profiles.join(','),
    NEOSYRINGE_BENCH_MODES: group.modes.join(','),
    NEOSYRINGE_BENCH_PROCESSES: String(plan.processes),
    NEOSYRINGE_BENCH_BUILD_PROCESSES: String(plan.processes),
    NEOSYRINGE_BENCH_SAMPLES: String(plan.samples),
  };
}

export function assertMeasuredGroup(report, plan, group, identity) {
  const wanted = [];
  for (const shape of group.shapes) for (const profile of group.profiles) for (const mode of group.modes) for (const size of group.sizes) {
    wanted.push(`${shape}|${profile}|${mode}|${size}`);
  }
  const cases = report.cases;
  if (!Array.isArray(cases)) throw new Error('performance report has no cases');
  const actual = cases.map(item => `${item.shape}|${item.profile}|${item.mode}|${item.size}`);
  if (JSON.stringify(actual.slice().sort()) !== JSON.stringify(wanted.sort())) throw new Error('performance coverage mismatch');
  if (report.environment?.sha !== identity.sourceSha || report.environment?.dirty !== false
    || JSON.stringify(report.provenance?.compiler) !== JSON.stringify(identity)
    || !HEX.test(report.provenance?.harnessSha256 ?? '')) throw new Error('performance provenance mismatch');
  if (report.params?.processes !== plan.processes || report.params?.samples !== plan.samples
    || report.params?.buildGroups !== `${plan.processes}x${plan.samples}; all sizes`) throw new Error('performance sampling mismatch');
  for (const item of cases) {
    if (item.error || !Number.isFinite(item.checksum) || !HEX.test(item.module?.sha256 ?? '')) throw new Error('invalid measured performance case');
    for (const name of metrics) {
      const rows = item.metrics?.[name]?.processes;
      if (!Array.isArray(rows) || rows.length !== plan.processes
        || rows.some(row => !Array.isArray(row) || row.length < (name === 'import' ? 1 : plan.samples)
          || row.some(value => !Number.isFinite(value) || value <= 0))) throw new Error(`invalid samples: ${name}`);
    }
  }
}
