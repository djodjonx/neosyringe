import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { receiptOf, runGroups } from '../../scripts/ci/lib/performance-groups.mjs';

// The weekly matrix cuts the full performance plan into slices, one CI job each. The slices file, the runner, the
// baseline preparation, the report and the pages are exercised here as they run: the two scripts as processes, the
// plan functions on the real files, the runner loop on tiny git roots.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const slicesFile = path.join(root, 'scripts/ci/weekly-matrix-plan.json');
const planFile = path.join(root, 'scripts/ci/performance-plan.json');
const IDS = [
  'historical-small-full',
  'historical-small-minimal',
  'large-1000-full',
  'large-1000-minimal',
  'large-5000-full-open',
  'large-5000-full-closed',
  'large-5000-minimal-open',
  'large-5000-minimal-closed',
];

interface Group {
  id: string;
  baselineSha: string;
  sizes: number[];
  shapes: string[];
  profiles: string[];
  modes: string[];
}
interface Plan {
  schemaVersion: 1;
  processes: number;
  samples: number;
  groups: Group[];
  partial?: boolean;
}
interface Slice extends Group {
  group: string;
}
interface SlicesFile {
  schemaVersion: number;
  processes: number;
  samples: number;
  slices: Slice[];
  gating?: string[];
}
// No declaration file for the plan module: it is loaded by a computed specifier and typed here.
interface PlanModule {
  readPerformancePlan(file: string): Plan;
  readSlicePlan?(file: string, plan: Plan): Slice[];
  slicePlanOf?(plan: Plan, slices: readonly Slice[], id: string): Plan;
  baselinesOf?(plan: Plan): string[];
}
let planModule: PlanModule;

beforeAll(async () => {
  planModule = (await import(/* @vite-ignore */ pathToFileURL(path.join(root, 'scripts/ci/lib/performance-plan.mjs')).href)) as PlanModule;
});

const scratch: string[] = [];
afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function temp(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  scratch.push(dir);
  return dir;
}

function script(name: string, args: readonly string[]) {
  const ran = spawnSync(process.execPath, [path.join(root, 'scripts/ci', name), ...args], { cwd: root, encoding: 'utf8' });
  return { status: ran.status, stdout: ran.stdout, stderr: ran.stderr };
}

function validSlices(): SlicesFile {
  expect(existsSync(slicesFile), 'scripts/ci/weekly-matrix-plan.json exists').toBe(true);
  return JSON.parse(readFileSync(slicesFile, 'utf8')) as SlicesFile;
}

function fileOf(content: unknown): string {
  const file = path.join(temp('weekly-matrix-'), 'slices.json');
  writeFileSync(file, JSON.stringify(content));
  return file;
}

function reasonOf(call: () => unknown): string {
  try {
    call();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return 'it did not throw';
}

const keysOf = (item: Pick<Group, 'shapes' | 'profiles' | 'modes' | 'sizes'>): string[] =>
  item.shapes.flatMap(shape => item.profiles.flatMap(profile => item.modes.flatMap(mode => item.sizes.map(size => `${shape}|${profile}|${mode}|${size}`))));

describe('the slices file', () => {
  it('large-5000 is cut into one slice per case', () => {
    const plan = planModule.readPerformancePlan(planFile);
    const group = plan.groups.find(candidate => candidate.id === 'large-5000');
    expect(group, 'performance-plan.json holds the group large-5000').toBeDefined();
    const all = validSlices().slices;
    const slices = all.filter(slice => slice.group === 'large-5000');
    expect(slices.map(slice => slice.id)).toEqual([
      'large-5000-full-open',
      'large-5000-full-closed',
      'large-5000-minimal-open',
      'large-5000-minimal-closed',
    ]);
    expect(slices.map(keysOf)).toEqual([['flat|full|open|5000'], ['flat|full|closed|5000'], ['flat|minimal|open|5000'], ['flat|minimal|closed|5000']]);
    expect(slices.map(slice => slice.baselineSha)).toEqual(slices.map(() => group?.baselineSha));
    expect(all.map(slice => slice.id)).not.toContain('large-5000');
  });

  it('bad slices file refused', () => {
    expect(typeof planModule.readSlicePlan, 'readSlicePlan is exported').toBe('function');
    const read = planModule.readSlicePlan!;
    const plan = planModule.readPerformancePlan(planFile);
    const valid = validSlices();
    // Valid: the slices of the file are the ones named, and their cases are the 64 cases of the plan, once each.
    const slices = read(slicesFile, plan);
    expect(slices.map(slice => slice.id)).toEqual(IDS);
    const planned = plan.groups.flatMap(keysOf).sort();
    expect(planned).toHaveLength(64);
    expect(slices.flatMap(keysOf).sort()).toEqual(planned);
    const refusal = (change: (file: SlicesFile) => void): string => {
      const copy = structuredClone(valid);
      change(copy);
      return reasonOf(() => read(fileOf(copy), plan));
    };
    const first = (copy: SlicesFile): Slice => copy.slices[0]!;
    expect(refusal(copy => { copy.schemaVersion = 2; })).toBe('slices: schema differs from the plan');
    expect(refusal(copy => { copy.processes = plan.processes + 1; })).toBe('slices: schema differs from the plan');
    expect(refusal(copy => { copy.samples = plan.samples + 1; })).toBe('slices: schema differs from the plan');
    expect(refusal(copy => { first(copy).group = 'no-such-group'; })).toBe('slices: unknown group no-such-group');
    expect(refusal(copy => { first(copy).baselineSha = 'f'.repeat(40); })).toBe('slices: baseline differs from group historical-small: historical-small-full');
    expect(refusal(copy => { first(copy).sizes.push(5000); })).toBe('slices: case outside group historical-small: flat|full|open|5000');
    expect(refusal(copy => { copy.slices.pop(); })).toBe('slices: case missing: flat|minimal|closed|5000');
    expect(refusal(copy => { copy.slices.push({ ...structuredClone(first(copy)), id: 'again' }); })).toBe('slices: case twice: flat|full|open|10');
    expect(refusal(copy => { copy.gating = ['build']; })).toBe('slices: gating is not allowed');
    expect(refusal(copy => { copy.slices = []; })).toBe('slices: no slice');
  });
});

describe('one slice of the plan', () => {
  function makeRepo(dir: string, marker: string): string {
    mkdirSync(path.join(dir, 'packages/core/dist'), { recursive: true });
    writeFileSync(path.join(dir, 'pnpm-lock.yaml'), `lock ${marker}\n`);
    writeFileSync(path.join(dir, 'packages/core/dist/index.js'), `export const marker = '${marker}';\n`);
    const git = (...args: string[]): string => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8' }).trim();
    git('init', '-q');
    git('add', '-A');
    git('commit', '-q', '-m', marker);
    return git('rev-parse', 'HEAD');
  }

  it('one slice alone, no receipt', () => {
    expect(typeof planModule.slicePlanOf, 'slicePlanOf is exported').toBe('function');
    const work = temp('weekly-slice-');
    const candidateRoot = path.join(work, 'candidate');
    makeRepo(candidateRoot, 'candidate');
    const staging = path.join(work, 'staging');
    const sha = makeRepo(staging, 'baseline');
    const baselinesDir = path.join(work, 'baselines');
    mkdirSync(baselinesDir);
    renameSync(staging, path.join(baselinesDir, sha));
    const group: Group = { id: 'g', baselineSha: sha, sizes: [10], shapes: ['flat'], profiles: ['full', 'minimal'], modes: ['open'] };
    const plan: Plan = { schemaVersion: 1, processes: 5, samples: 7, groups: [group] };
    const slices: Slice[] = [
      { ...group, id: 'g-full', group: 'g', profiles: ['full'] },
      { ...group, id: 'g-minimal', group: 'g', profiles: ['minimal'] },
    ];
    const alone = planModule.slicePlanOf!(plan, slices, 'g-minimal');
    expect(alone.partial).toBe(true);
    expect(alone.processes).toBe(5);
    expect(alone.samples).toBe(7);
    expect(alone.groups).toEqual([{ id: 'g-minimal', baselineSha: sha, sizes: [10], shapes: ['flat'], profiles: ['minimal'], modes: ['open'] }]);
    expect(reasonOf(() => planModule.slicePlanOf!(plan, slices, 'g-none'))).toBe('unknown slice: g-none');
    // The runner measures that one group and no other; the measure double fails every step, so no group passes.
    const measured = new Set<string>();
    const result = runGroups({
      plan: alone,
      candidateRoot,
      baselinesDir,
      outDir: path.join(work, 'out'),
      measure: step => {
        measured.add(step.group.id);
        return { status: null, error: 'not measured here' };
      },
    });
    expect([...measured]).toEqual(['g-minimal']);
    expect(result.lines).toEqual(['performance group g-minimal: error: baseline-calibration: not measured here']);
    expect((result as { partial?: boolean }).partial).toBe(true);
    expect(existsSync(path.join(work, 'out/g-minimal'))).toBe(true);
    expect(existsSync(path.join(work, 'out/g-full'))).toBe(false);
    // A partial run that passes is no receipt: only a whole plan certifies the candidate.
    const input = { sourceSha: sha, artifactSet: 'set', planSha256: 'a'.repeat(64) };
    const passed = { lines: [], groups: [], verdict: 'pass' as const, exitCode: 0 as const };
    expect(receiptOf(passed, input)).toMatchObject({ verdict: 'pass', planSha256: input.planSha256 });
    expect(receiptOf({ ...passed, partial: true } as typeof passed, input)).toBeNull();
  });

  it('runner refuses a bad slice', () => {
    const out = path.join(temp('weekly-out-'), 'never');
    const run = (...args: string[]) => script('qualify-performance.mjs', [...args, '--out', out]);
    const unknown = run('--slice', 'nope');
    expect(unknown.status).toBe(1);
    expect(unknown.stderr.trim()).toBe('unknown slice: nope');
    const gate = run('--slice', 'large-5000-full-open', '--gate');
    expect(gate.status).toBe(1);
    expect(gate.stderr.trim()).toBe('--slice cannot be used with --gate');
    const empty = fileOf({ ...validSlices(), slices: [] });
    const bad = run('--slice', 'large-5000-full-open', '--slices', empty);
    expect(bad.status).toBe(1);
    expect(bad.stderr.trim()).toBe('slices: no slice');
    // Nothing was measured, nothing was created.
    expect(existsSync(out)).toBe(false);
  });

  it('prepare takes one slice', () => {
    // `--out` is the checkout itself, so a script that did not refuse first would stop at "outside the worktree" and never fetch.
    const unknown = script('prepare-performance-baselines.mjs', ['--slice', 'nope', '--out', root]);
    expect(unknown.status).toBe(1);
    expect(unknown.stderr).toContain('unknown slice: nope');
    const empty = fileOf({ ...validSlices(), slices: [] });
    const bad = script('prepare-performance-baselines.mjs', ['--slice', 'large-5000-full-open', '--slices', empty, '--out', root]);
    expect(bad.status).toBe(1);
    expect(bad.stderr).toContain('slices: no slice');
    // The baselines of a slice are the one revision of its group, not the two of the plan.
    expect(typeof planModule.baselinesOf, 'baselinesOf is exported').toBe('function');
    const plan = planModule.readPerformancePlan(planFile);
    const slices = planModule.readSlicePlan!(slicesFile, plan);
    expect(planModule.baselinesOf!(plan)).toHaveLength(2);
    expect(planModule.baselinesOf!(planModule.slicePlanOf!(plan, slices, 'large-5000-full-open'))).toEqual(['09f992cf4a9bcf38c04ce1e015f75ac31f988fd8']);
    expect(planModule.baselinesOf!(planModule.slicePlanOf!(plan, slices, 'historical-small-minimal'))).toEqual(['ba192b457f0efa13149cc7f64a647c7d9b5c86b3']);
  });
});

describe('the weekly report', () => {
  type Needs = Record<string, { result: string; outputs: Record<string, never> }>;
  const good: Needs = { slice: { result: 'success', outputs: {} }, campaign: { result: 'success', outputs: {} } };

  /** A download of the slice artifacts: one folder per artifact, as `download-artifact` writes them. */
  function download(verdicts: Record<string, string | undefined>): string {
    const dir = temp('weekly-download-');
    for (const id of IDS) {
      const verdict = verdicts[id];
      if (verdict === undefined) continue;
      mkdirSync(path.join(dir, `weekly-slice-${id}`), { recursive: true });
      writeFileSync(path.join(dir, `weekly-slice-${id}`, 'performance-groups.txt'), `performance group ${id}: ${verdict}\n`);
    }
    return dir;
  }

  function report(verdicts: Record<string, string | undefined>, needs: Needs) {
    const file = path.join(temp('weekly-needs-'), 'needs.json');
    writeFileSync(file, JSON.stringify(needs));
    return script('weekly-report.mjs', ['--slices-dir', download(verdicts), '--needs', file, '--plan', slicesFile]);
  }

  const allPass = Object.fromEntries(IDS.map(id => [id, 'pass']));

  it('report fails on a bad slice or job', () => {
    const ok = report(allPass, good);
    expect(ok.status, ok.stderr).toBe(0);
    expect(ok.stdout.trimEnd().split('\n')).toEqual([
      ...IDS.map(id => `slice ${id}: pass`),
      'job slice: success',
      'job campaign: success',
    ]);
    const failed = report({ ...allPass, 'large-5000-full-open': 'fail' }, good);
    expect(failed.status).toBe(1);
    expect(failed.stdout).toContain('slice large-5000-full-open: fail\n');
    const missing = report({ ...allPass, 'large-1000-full': undefined }, good);
    expect(missing.status).toBe(1);
    expect(missing.stdout).toContain('slice large-1000-full: missing\n');
    for (const result of ['failure', 'cancelled', 'skipped']) {
      const bad = report(allPass, { ...good, campaign: { result, outputs: {} } });
      expect(bad.status, result).toBe(1);
      expect(bad.stdout, result).toContain(`job campaign: ${result}\n`);
    }
  });
});

describe('the pages', () => {
  it('qualification.md slices equal file', () => {
    const page = readFileSync(path.join(root, 'contributing/release/qualification.md'), 'utf8').split('\n');
    const heading = page.indexOf('## Weekly full matrix');
    expect(heading, 'qualification.md has "## Weekly full matrix"').toBeGreaterThan(-1);
    // The section is the last one: no line of the page above it moves.
    const section = page.slice(heading + 1);
    expect(section.some(line => line.startsWith('## '))).toBe(false);
    const listed = section.map(line => /^- `([a-z0-9-]+)`/.exec(line)?.[1]).filter((id): id is string => id !== undefined);
    expect(listed).toEqual(validSlices().slices.map(slice => slice.id));
    const archives = readFileSync(path.join(root, 'contributing/release/exact-archives.md'), 'utf8');
    expect(archives).toContain('weekly-matrix-plan.json');
  });
});
