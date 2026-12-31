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
  // `buildSamples`: the builds of a `build` group, at least `samples`. Absent: `samples`.
  if ('buildSamples' in plan && !(Number.isInteger(plan.buildSamples) && plan.buildSamples >= plan.samples)) throw new Error('invalid performance buildSamples');
  if ('gating' in plan) assertGating(plan.gating);
  // `remeasure`: how many times a case with an inconclusive gating row is measured again. Absent: never.
  if ('remeasure' in plan && !(Number.isInteger(plan.remeasure) && plan.remeasure >= 1 && plan.remeasure <= 3)) throw new Error('invalid performance remeasure');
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

const keysOf = item => item.shapes.flatMap(shape => item.profiles.flatMap(profile => item.modes.flatMap(mode => item.sizes.map(size => `${shape}|${profile}|${mode}|${size}`))));

/**
 * The slices of the weekly matrix: `file` cuts the groups of `plan` into jobs. The slices must repeat the schema, the
 * processes and the samples of the plan, name a group of it with its baseline, and hold every case of the plan once,
 * none of another group. A `gating` list is refused: a slice measures every metric. Returns the `slices`.
 */
export function readSlicePlan(file, plan) {
  const refuse = message => { throw new Error(`slices: ${message}`); };
  const content = JSON.parse(readFileSync(file, 'utf8'));
  if (content.schemaVersion !== plan.schemaVersion || content.processes !== plan.processes || content.samples !== plan.samples) refuse('schema differs from the plan');
  if ('gating' in content) refuse('gating is not allowed');
  if (!Array.isArray(content.slices) || !content.slices.length) refuse('no slice');
  const seen = new Set();
  for (const slice of content.slices) {
    const group = plan.groups.find(item => item.id === slice.group);
    if (!group) refuse(`unknown group ${slice.group}`);
    if (slice.baselineSha !== group.baselineSha) refuse(`baseline differs from group ${group.id}: ${slice.id}`);
    uniqueList(slice.sizes, size => Number.isInteger(size) && size > 0, 'sizes');
    uniqueList(slice.shapes, shape => ['flat', 'chain', 'diamond', 'multi', 'parent'].includes(shape), 'shapes');
    uniqueList(slice.profiles, profile => ['full', 'minimal'].includes(profile), 'profiles');
    uniqueList(slice.modes, mode => ['open', 'closed'].includes(mode), 'modes');
    const own = new Set(keysOf(group));
    for (const key of keysOf(slice)) {
      if (!own.has(key)) refuse(`case outside group ${group.id}: ${key}`);
      if (seen.has(key)) refuse(`case twice: ${key}`);
      seen.add(key);
    }
  }
  for (const group of plan.groups) for (const key of keysOf(group)) if (!seen.has(key)) refuse(`case missing: ${key}`);
  return content.slices;
}

/** The slices file of a run: `--slices <file>`, else the weekly matrix next to the plans. */
export function slicesFileOf(argv, root) {
  const at = argv.indexOf('--slices');
  if (at < 0) return path.join(root, 'scripts/ci/weekly-matrix-plan.json');
  if (!argv[at + 1]) throw new Error('missing --slices');
  return path.resolve(argv[at + 1]);
}

/** The plan of one slice: one group named by the slice, `partial` so that no receipt certifies the candidate from it. */
export function slicePlanOf(plan, slices, id) {
  const slice = slices.find(item => item.id === id);
  if (!slice) throw new Error(`unknown slice: ${id}`);
  return { ...plan, partial: true, groups: [{ id: slice.id, baselineSha: slice.baselineSha, sizes: slice.sizes, shapes: slice.shapes, profiles: slice.profiles, modes: slice.modes }] };
}

/**
 * The plan a `--slice <id>` option names, validated against the full plan, or `plan` itself without it.
 * `--slice` with `--gate` is refused: the release gate has no slices.
 */
export function planOfArgv(argv, plan, root) {
  const at = argv.indexOf('--slice');
  if (at < 0) return plan;
  if (argv.includes('--gate')) throw new Error('--slice cannot be used with --gate');
  if (!argv[at + 1]) throw new Error('missing --slice');
  return slicePlanOf(plan, readSlicePlan(slicesFileOf(argv, root), plan), argv[at + 1]);
}

/** The baseline revisions a plan measures against, once each. */
export function baselinesOf(plan) {
  return [...new Set(plan.groups.map(group => group.baselineSha))];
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
    ...(plan.buildSamples === undefined ? {} : { NEOSYRINGE_BENCH_BUILD_SAMPLES: String(plan.buildSamples) }),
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
  const buildSamples = plan.buildSamples ?? plan.samples;
  if (report.params?.processes !== plan.processes || report.params?.samples !== plan.samples
    || report.params?.buildGroups !== `${plan.processes}x${buildSamples}; all sizes`) throw new Error('performance sampling mismatch');
  for (const item of cases) {
    if (item.error || !Number.isFinite(item.checksum) || !HEX.test(item.module?.sha256 ?? '')) throw new Error('invalid measured performance case');
    for (const name of metrics) {
      const least = name === 'import' ? 1 : name === 'build' ? buildSamples : plan.samples;
      const rows = item.metrics?.[name]?.processes;
      if (!Array.isArray(rows) || rows.length !== plan.processes
        || rows.some(row => !Array.isArray(row) || row.length < least
          || row.some(value => !Number.isFinite(value) || value <= 0))) throw new Error(`invalid samples: ${name}`);
    }
  }
}
