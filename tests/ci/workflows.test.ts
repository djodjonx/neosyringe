import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { RELEASE_COMMANDS } from '../../scripts/ci/lib/qualification.mjs';
import { consumerTypeCommands } from '../../scripts/ci/lib/candidate-types.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

interface Step {
  id?: string;
  workingDirectory?: string;
  name?: string;
  uses?: string;
  run?: string;
  if?: string;
  continueOnError: boolean;
  with: Record<string, string | number>;
  env: Record<string, string>;
}

interface Job {
  name: string | undefined;
  runsOn: string | undefined;
  needs: string[];
  if?: string;
  continueOnError: boolean;
  timeoutMinutes: number | undefined;
  permissions: Record<string, string>;
  steps: Step[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Parse `X.Y.Z` as three numbers, or null when the string has any other shape. */
function parseVersion(value: string): [number, number, number] | null {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(value);
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

/**
 * The release-please rule: every `release-as` of `config.packages` is absent, or strictly above the
 * version of the same key in `manifest` (major, minor, patch compared as numbers). Throws otherwise.
 */
function assertReleaseAsAboveManifest(config: unknown, manifest: unknown): void {
  if (!isRecord(config) || !isRecord(config.packages)) throw new Error('release-please config has no packages');
  if (!isRecord(manifest)) throw new Error('release-please manifest is not an object');
  for (const [name, entry] of Object.entries(config.packages)) {
    if (!isRecord(entry) || !('release-as' in entry)) continue;
    const pin = entry['release-as'];
    const pinned = typeof pin === 'string' ? parseVersion(pin) : null;
    if (pinned === null) throw new Error(`${name}: release-as ${JSON.stringify(pin)} is not X.Y.Z`);
    const published = manifest[name];
    const current = typeof published === 'string' ? parseVersion(published) : null;
    if (current === null) throw new Error(`${name}: manifest version ${JSON.stringify(published)} is not X.Y.Z`);
    const above =
      pinned[0] !== current[0] ? pinned[0] > current[0] : pinned[1] !== current[1] ? pinned[1] > current[1] : pinned[2] > current[2];
    if (!above) throw new Error(`${name}: release-as ${pin} is not above the manifest version ${published}`);
  }
}

function stringList(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
}

function stringMap(value: unknown): Record<string, string> {
  if (!isRecord(value)) return {};
  const out: Record<string, string> = {};
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === 'string') out[key] = item;
  }
  return out;
}

function asStep(value: unknown): Step {
  if (!isRecord(value)) throw new Error('workflow step is not an object');
  const withValues: Record<string, string | number> = {};
  if (isRecord(value.with)) {
    for (const [key, item] of Object.entries(value.with)) {
      if (typeof item === 'string' || typeof item === 'number') withValues[key] = item;
    }
  }
  return {
    id: typeof value.id === 'string' ? value.id : undefined,
    workingDirectory: typeof value['working-directory'] === 'string' ? value['working-directory'] : undefined,
    name: typeof value.name === 'string' ? value.name : undefined,
    uses: typeof value.uses === 'string' ? value.uses : undefined,
    run: typeof value.run === 'string' ? value.run : undefined,
    if: typeof value.if === 'string' ? value.if : undefined,
    continueOnError: value['continue-on-error'] === true,
    with: withValues,
    env: stringMap(value.env),
  };
}

function asJob(value: unknown): Job {
  if (!isRecord(value)) throw new Error('workflow job is not an object');
  return {
    name: typeof value.name === 'string' ? value.name : undefined,
    runsOn: typeof value['runs-on'] === 'string' ? value['runs-on'] : undefined,
    needs: stringList(value.needs),
    if: typeof value.if === 'string' ? value.if : undefined,
    continueOnError: value['continue-on-error'] === true,
    timeoutMinutes: typeof value['timeout-minutes'] === 'number' ? value['timeout-minutes'] : undefined,
    permissions: stringMap(value.permissions),
    steps: Array.isArray(value.steps) ? value.steps.map(asStep) : [],
  };
}

function loadJobs(file: string): Record<string, Job> {
  const parsed: unknown = parse(readFileSync(path.join(root, file), 'utf8'));
  if (!isRecord(parsed) || !isRecord(parsed.jobs)) throw new Error(`no jobs in ${file}`);
  const jobs: Record<string, Job> = {};
  for (const [name, job] of Object.entries(parsed.jobs)) jobs[name] = asJob(job);
  return jobs;
}

function runs(job: Job): string[] {
  return job.steps.map((step) => step.run).filter((run): run is string => run !== undefined);
}

const CHECKOUT = 'actions/checkout@11d5960a326750d5838078e36cf38b85af677262';
const WINDOWS_CORE_TEST = 'pnpm --filter @djodjonx/neosyringe-core run test --shard=${{ matrix.shard }}/2';
const WINDOWS_PACKAGES_TEST = 'pnpm -r --workspace-concurrency=1 --no-bail --filter "!@djodjonx/neosyringe-core" --filter "!@djodjonx/neosyringe-plugin" run test';
const WINDOWS_PLUGIN_TEST = 'pnpm --filter @djodjonx/neosyringe-plugin run test';
/** The suites of the jobs cut in two shards. */
const E2E_SHARD = 'pnpm test:e2e --shard=${{ matrix.shard }}/2';
const TEST_CI_SHARD = 'pnpm test:ci --shard=${{ matrix.shard }}/2';
const WINDOWS_JOBS = ['windows-core', 'windows-packages', 'windows-e2e', 'windows-plugin'];
/**
 * The coverage suite of ci.yml, cut by package: core and the plugin in shards in `test-core` and `test-plugin`, merged in their
 * `-coverage` job, every other package in `test`.
 */
const CORE_SHARD = 'pnpm --filter @djodjonx/neosyringe-core run test --shard=${{ matrix.shard }}/${{ matrix.shards }}';
const ZERO_THRESHOLDS = ['statements', 'branches', 'functions', 'lines'].map((metric) => `--coverage.thresholds.${metric}=0`).join(' ');
const CORE_SHARD_COVERAGE = `${CORE_SHARD} --coverage --reporter=blob --reporter=default ${ZERO_THRESHOLDS}`;
const CORE_MERGE = 'pnpm --filter @djodjonx/neosyringe-core exec vitest run --merge-reports --coverage';
const PACKAGES_COVERAGE = 'pnpm -r --workspace-concurrency=1 --filter "!@djodjonx/neosyringe-core" --filter "!@djodjonx/neosyringe-plugin" run test --coverage';
const COVERAGE_JOBS = ['test', 'test-core-coverage', 'test-plugin-coverage'];
const CODECOV = 'codecov/codecov-action@b9fd7d16f6d7d1b5d2bec1a2887e65ceed900238';
const REQUIRED_NEEDS = ['test', 'test-core', 'test-ci', 'security', 'e2e', 'consumer-types', 'distribution', 'typescript-6', 'typescript-7-1', 'workflow-lint', 'pr-title', 'windows-core', 'windows-packages', 'windows-e2e', 'test-core-coverage', 'typescript-6-e2e', 'test-plugin', 'test-plugin-coverage', 'typescript-6-core', 'typescript-7-1-e2e', 'windows-plugin', 'official-templates', 'direct-run', 'bun', 'docs'];
/** How the runtime jobs get TypeScript 6.0.3, which is in no lockfile entry, and the package folder their suites are given. */
const INSTALL_TYPESCRIPT_6 = 'npm install --prefix "$RUNNER_TEMP/typescript-6" typescript@6.0.3';
const TYPESCRIPT_6_FOLDER = '${{ runner.temp }}/typescript-6/node_modules/typescript';
const SETUP = './.github/actions/setup-node-pnpm';
const UPLOAD_ARTIFACT = 'actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02';
const DOWNLOAD_ARTIFACT = 'actions/download-artifact@d3f86a106a0bac45b974a628896c90dbdf5c8093';
const BLOB_FOLDER = 'packages/core/.vitest-reports';
/** The eight legs of `test-core`, as `node: shard/shards`. */
const CORE_LEGS = ['22: 1/4', '22: 2/4', '22: 3/4', '22: 4/4', '24: 1/2', '24: 2/2', '26: 1/2', '26: 2/2'];
/** How a job of ci.yml replaces the workspace TypeScript by 6.0.3, and asserts it. */
const USE_TYPESCRIPT_6 = `printf 'overrides:\\n  typescript: 6.0.3\\n' >> pnpm-workspace.yaml && pnpm install --no-frozen-lockfile --ignore-scripts && test "$(node -p "require('typescript').version")" = 6.0.3\n`;

/** The jobs of ci.yml that run on windows-latest, in file order. */
function windowsJobs(jobs: Record<string, Job>): Record<string, Job> {
  return Object.fromEntries(Object.entries(jobs).filter(([, job]) => job.runsOn === 'windows-latest'));
}

/** The steps of a job of ci.yml as written: `asStep` drops the booleans of `with`. */
function rawSteps(key: string): Array<Record<string, unknown>> {
  const jobs = rawWorkflow('.github/workflows/ci.yml').jobs;
  const job = isRecord(jobs) ? jobs[key] : undefined;
  return isRecord(job) && Array.isArray(job.steps) ? job.steps.filter(isRecord) : [];
}

/** The matrix of `test-core`, one `node: shard/shards` per leg. */
function coreLegs(): string[] {
  const jobs = rawWorkflow('.github/workflows/ci.yml').jobs;
  const job = isRecord(jobs) ? jobs['test-core'] : undefined;
  const strategy = isRecord(job) && isRecord(job.strategy) ? job.strategy : {};
  const include = isRecord(strategy.matrix) && Array.isArray(strategy.matrix.include) ? strategy.matrix.include.filter(isRecord) : [];
  return include.map((leg) => `${String(leg['node-version'])}: ${String(leg.shard)}/${String(leg.shards)}`);
}

/** The names of the workspace packages, read from packages/*\/package.json. */
function packageNames(): string[] {
  return readdirSync(path.join(root, 'packages'))
    .filter((dir) => existsSync(path.join(root, 'packages', dir, 'package.json')))
    .map((dir) => (JSON.parse(readFileSync(path.join(root, 'packages', dir, 'package.json'), 'utf8')) as { name: string }).name);
}

/** Whether a `pnpm ... --filter X` command selects the package: each `!X` leaves X out, a plain `X` keeps only the ones named. */
function filterSelects(command: string, name: string): boolean {
  const tokens: string[] = command.match(/"[^"]*"|\S+/g) ?? [];
  const filters = tokens.flatMap((token, at) => (token === '--filter' ? [(tokens[at + 1] ?? '').replace(/^"|"$/g, '')] : []));
  const only = filters.filter((filter) => !filter.startsWith('!'));
  return !filters.includes(`!${name}`) && (only.length === 0 || only.includes(name));
}

/** `first-last` (1-based) of a top-level job of ci.yml: its key line to its last non-blank line. */
function jobLines(key: string): string {
  const lines = readFileSync(path.join(root, '.github/workflows/ci.yml'), 'utf8').split('\n');
  const start = lines.findIndex((line) => line === `  ${key}:`);
  if (start < 0) return `${key}: not in ci.yml`;
  let end = start;
  for (let at = start + 1; at < lines.length && !/^ {0,2}\S/.test(lines[at] ?? ''); at++) {
    if ((lines[at] ?? '').trim() !== '') end = at;
  }
  return `${start + 1}-${end + 1}`;
}

/** The 1-based line of ci.yml, inside the job `key`, that reads `text` once trimmed; 0 when there is none. */
function ciLine(key: string, text: string): number {
  const [from = 0, to = 0] = jobLines(key).split('-').map(Number);
  const lines = readFileSync(path.join(root, '.github/workflows/ci.yml'), 'utf8').split('\n');
  return lines.findIndex((line, index) => index + 1 >= from && index + 1 <= to && line.trim() === text) + 1;
}

/** The one line of a page that holds `marker`. */
function pageLine(file: string, marker: string): string {
  const found = readFileSync(path.join(root, file), 'utf8').split('\n').filter((line) => line.includes(marker));
  expect(found, `${file}: one line holds "${marker}"`).toHaveLength(1);
  return found[0] ?? '';
}

/** What the compatibility page gets wrong about the jobs that run on windows-latest: a denial, or a step it does not name. */
function windowsPageProblems(jobs: Record<string, Job>, page: string): string[] {
  const problems: string[] = [];
  for (const [name, job] of Object.entries(jobs)) {
    if (job.runsOn !== 'windows-latest') continue;
    if (/no file under `?\.github\/workflows`? sets `?windows-latest/i.test(page)) {
      problems.push(`the page says no workflow sets windows-latest, job ${name} does`);
    }
    for (const command of runs(job)) {
      if (!page.includes(`\`${command}\``)) problems.push(`job ${name} runs \`${command}\`, the page does not name it`);
    }
  }
  return problems;
}

function workflowOn(file: string): Record<string, unknown> {
  const absolute = path.join(root, file);
  if (!existsSync(absolute)) return {};
  const parsed: unknown = parse(readFileSync(absolute, 'utf8'));
  if (!isRecord(parsed) || !isRecord(parsed.on)) return {};
  return parsed.on;
}

/** Expand the checked release entry point into its actual qualification commands. */
function releaseCommands(): string[] {
  const steps = runs(loadJobs('.github/workflows/release.yml').verify!);
  expect(steps.some(command => command.includes('scripts/ci/qualify.mjs') && command.includes('--profile release --run'))).toBe(true);
  const context = { candidate: '/candidate/candidate.json', logsDir: '/qualification' };
  const consumers = consumerTypeCommands({ packages: [
    { name: '@djodjonx/neosyringe', file: '/candidate/api.tgz' },
    { name: '@djodjonx/neosyringe-ui', file: '/candidate/ui.tgz' },
  ] });
  return [...steps, ...RELEASE_COMMANDS.map(command => [command.command, ...command.args(context)].join(' ')),
    ...consumers.map(args => ['node', ...args].join(' '))];
}

const DOCS_WORKFLOW = '.github/workflows/docs.yml';
const PROMOTE_WORKFLOW = '.github/workflows/promote.yml';
const PAGES_PERMISSIONS = { contents: 'read', pages: 'write', 'id-token': 'write' };

/** The whole parsed workflow: `loadJobs` drops the keys these tests read (`permissions` as written, `uses`, `with`). */
function rawWorkflow(file: string): Record<string, unknown> {
  const parsed: unknown = parse(readFileSync(path.join(root, file), 'utf8'));
  if (!isRecord(parsed)) throw new Error(`${file} is not a mapping`);
  return parsed;
}

/** The jobs of promote.yml that call the docs deploy workflow. */
function docsCallers(): Array<[string, Record<string, unknown>]> {
  const jobs = rawWorkflow(PROMOTE_WORKFLOW).jobs;
  return Object.entries(isRecord(jobs) ? jobs : {}).filter(
    (entry): entry is [string, Record<string, unknown>] => isRecord(entry[1]) && entry[1].uses === `./${DOCS_WORKFLOW}`,
  );
}

function reaches(jobs: Record<string, Job>, start: string, target: string): boolean {
  const seen = new Set<string>();
  const pending = [start];
  while (pending.length > 0) {
    const current = pending.pop();
    if (current === undefined || seen.has(current)) continue;
    if (current === target) return true;
    seen.add(current);
    const job = jobs[current];
    if (job) pending.push(...job.needs);
  }
  return false;
}

describe('CI workflows', () => {
  it('T13-A01 e2e after build', () => {
    const jobs = loadJobs('.github/workflows/ci.yml');
    const e2e = jobs.e2e;
    expect(e2e).toBeDefined();
    const commands = runs(e2e!);
    const buildAt = commands.indexOf('pnpm build');
    const e2eAt = commands.indexOf(E2E_SHARD);
    expect(buildAt).toBeGreaterThanOrEqual(0);
    expect(e2eAt).toBeGreaterThan(buildAt);
    expect(e2e!.continueOnError).toBe(false);
    const e2eStep = e2e!.steps.find((step) => step.run === E2E_SHARD);
    expect(e2eStep?.continueOnError).toBe(false);
    const setup = e2e!.steps.find((step) => step.uses === './.github/actions/setup-node-pnpm');
    expect(String(setup?.with['node-version'])).toBe('22');
  });

  it('T13-A05 publish needs verify', () => {
    const jobs = loadJobs('.github/workflows/release.yml');
    const publishing = ['publish', 'publish-vscode'];
    for (const name of publishing) {
      expect(reaches(jobs, name, 'verify'), name).toBe(true);
      const condition = jobs[name]?.if ?? '';
      expect(condition.includes('always()'), name).toBe(false);
      expect(condition.includes('failure()'), name).toBe(false);
      expect(condition.includes('cancelled()'), name).toBe(false);
    }
    const releasePlease = jobs['release-please'];
    expect(releasePlease?.if).toContain("github.event.workflow_run.conclusion == 'success'");
    expect(releasePlease?.if).toContain("github.event.workflow_run.event == 'push'");
    const publish = jobs.publish;
    expect(runs(publish!).join('\n')).toContain('--provenance');
    expect(publish?.permissions['id-token']).toBe('write');
    const verifyCommands = releaseCommands();
    expect(verifyCommands).toContain('pnpm build');
    const ci = loadJobs('.github/workflows/ci.yml');
    const sourceCi = runs(ci.test!);
    expect(sourceCi.some(command => command.includes('pnpm lint'))).toBe(true);
    expect(sourceCi).toContain('pnpm typecheck');
    expect(sourceCi).toContain(PACKAGES_COVERAGE);
    expect(runs(ci['test-core']!)).toContain(CORE_SHARD);
    expect(runs(ci['test-core']!)).toContain(CORE_SHARD_COVERAGE);
    expect(runs(ci['test-core-coverage']!)).toContain(CORE_MERGE);
    expect(runs(ci['test-plugin-coverage']!)).toContain(PLUGIN_MERGE);
    expect(runs(ci['test-ci']!)).toContain(TEST_CI_SHARD);
    expect(runs(ci.e2e!)).toContain(E2E_SHARD);
    const coreRuns = [`${WINDOWS_CORE_TEST} --coverage`, CORE_SHARD, CORE_SHARD_COVERAGE, CORE_MERGE, PLUGIN_TEST, PLUGIN_SHARD_COVERAGE, PLUGIN_MERGE];
    for (const repeated of ['pnpm lint', 'pnpm typecheck', 'pnpm test:coverage', ...coreRuns, PACKAGES_COVERAGE, 'pnpm test:ci', 'pnpm test:e2e', TEST_CI_SHARD, E2E_SHARD]) {
      expect(verifyCommands).not.toContain(repeated);
    }
    expect(verifyCommands.some(command => command.includes('--measure') || command.includes('prepare-performance-baselines'))).toBe(false);
    expect(verifyCommands).toContain('node scripts/ci/consumer-dist.mjs --candidate /candidate/candidate.json');
    expect(verifyCommands.some(command => command.includes('tests/ci/workspace-consumer.test.ts'))).toBe(true);
    const bundleCheck = jobs.verify!.steps.find(step => step.run?.includes('scripts/ci/publish-candidate.mjs'));
    expect(bundleCheck?.run).toContain('--qualification');
    expect(bundleCheck?.run).not.toContain('--publish');
    expect(bundleCheck?.continueOnError).toBe(false);
    expect(verifyCommands).toContain('node scripts/ci/consumer-types.mjs tests/consumer-types/positive');
    expect(verifyCommands).toContain(
      'node scripts/ci/consumer-types.mjs tests/consumer-types/negative --expect-file expected-diagnostic.txt',
    );
    expect(verifyCommands).toContain('node scripts/ci/check-dist.mjs');
  });

  it('full qualification runs weekly, matrix', () => {
    const file = '.github/workflows/qualification.yml';
    const parsed: unknown = parse(readFileSync(path.join(root, file), 'utf8'));
    if (!isRecord(parsed) || !isRecord(parsed.on)) throw new Error('missing workflow triggers');
    // One weekly cron (a day of the week, any day of the month) and the manual run.
    expect(Object.keys(parsed.on).sort()).toEqual(['schedule', 'workflow_dispatch']);
    const schedule = parsed.on.schedule;
    expect(Array.isArray(schedule) && schedule.length === 1).toBe(true);
    const cron = Array.isArray(schedule) && isRecord(schedule[0]) ? schedule[0].cron : undefined;
    expect(cron).toBe('0 3 * * 0');
    const fields = typeof cron === 'string' ? cron.split(' ') : [];
    expect(fields[2]).toBe('*');
    expect(fields[4]).not.toBe('*');
    expect(parsed.permissions).toEqual({ contents: 'read' });
    const jobs = loadJobs(file);
    expect(Object.keys(jobs)).toEqual(['slice', 'campaign', 'report']);
    const slicesPath = path.join(root, 'scripts/ci/weekly-matrix-plan.json');
    expect(existsSync(slicesPath), 'scripts/ci/weekly-matrix-plan.json exists').toBe(true);
    const ids = (JSON.parse(readFileSync(slicesPath, 'utf8')) as { slices: { id: string }[] }).slices.map(slice => slice.id);
    const rawJobs = isRecord(parsed.jobs) ? parsed.jobs : {};
    const strategy = isRecord(rawJobs.slice) && isRecord(rawJobs.slice.strategy) ? rawJobs.slice.strategy : {};
    expect(strategy['fail-fast']).toBe(false);
    expect(isRecord(strategy.matrix) ? strategy.matrix.slice : undefined).toEqual(ids);
    for (const [name, job] of Object.entries(jobs)) {
      expect(job.continueOnError, `${name} continue-on-error`).toBe(false);
      expect(job.steps.every(step => !step.continueOnError), `${name} steps continue-on-error`).toBe(true);
      expect(runs(job).some(command => command.includes('--publish') || command.includes('npm publish') || command.includes('pnpm publish')), `${name} publishes`).toBe(false);
    }
    const slice = jobs.slice!;
    const campaign = jobs.campaign!;
    const report = jobs.report!;
    expect(slice.timeoutMinutes).toBeLessThanOrEqual(240);
    expect(campaign.timeoutMinutes).toBeLessThanOrEqual(240);
    expect(report.timeoutMinutes).toBeLessThanOrEqual(15);
    for (const job of [slice, campaign]) {
      const checkout = job.steps.find(step => step.uses === 'actions/checkout@11d5960a326750d5838078e36cf38b85af677262');
      expect(checkout?.with.ref).toBe('${{ github.sha }}');
    }
    const sliceRuns = runs(slice);
    expect(sliceRuns.some(command => /prepare-performance-baselines\.mjs\s+--slice \$\{\{ matrix\.slice \}\}/.test(command))).toBe(true);
    expect(sliceRuns.some(command => /qualify-performance\.mjs[^\n]*--slice \$\{\{ matrix\.slice \}\}/.test(command.replace(/\\?\n/g, ' ')))).toBe(true);
    const sliceUpload = slice.steps.find(step => step.uses?.startsWith('actions/upload-artifact@'));
    expect(sliceUpload?.if).toBe('always()');
    expect(sliceUpload?.with.name).toBe('weekly-slice-${{ matrix.slice }}');
    expect(runs(campaign).some(command => command.includes('qualify.mjs') && command.includes('--profile full --run --measure --skip bench-budget'))).toBe(true);
    const campaignUpload = campaign.steps.find(step => step.uses?.startsWith('actions/upload-artifact@'));
    expect(campaignUpload?.if).toBe('always()');
    expect(campaignUpload?.with.name).toBe('weekly-campaign');
    // The report is its own job: it runs whatever the others gave, reads their artifacts and their results.
    expect(report.if).toBe('always()');
    expect(report.needs).toEqual(['slice', 'campaign']);
    const download = report.steps.find(step => step.uses?.startsWith('actions/download-artifact@'));
    expect(download?.uses).toBe('actions/download-artifact@d3f86a106a0bac45b974a628896c90dbdf5c8093');
    expect(download?.with.pattern).toBe('weekly-slice-*');
    const reportStep = report.steps.find(step => step.run?.includes('scripts/ci/weekly-report.mjs'));
    expect(reportStep?.run).toContain('$GITHUB_STEP_SUMMARY');
    expect(JSON.stringify(reportStep)).toContain('toJSON(needs)');
  });

  it('release workflows ignore the weekly run', () => {
    for (const file of ['.github/workflows/release.yml', '.github/workflows/release-gate.yml']) {
      const text = readFileSync(path.join(root, file), 'utf8');
      for (const name of ['qualification.yml', 'Full qualification', 'weekly-slice-', 'weekly-campaign']) {
        expect(text.includes(name), `${file} names ${name}`).toBe(false);
      }
    }
    // The weekly run does upload what the release workflows must not read.
    expect(readFileSync(path.join(root, '.github/workflows/qualification.yml'), 'utf8')).toContain('weekly-slice-');
  });

  it('release gate is manual, read-only, bounded, no publishing', () => {
    const file = '.github/workflows/release-gate.yml';
    expect(existsSync(path.join(root, file)), `${file} exists`).toBe(true);
    const parsed: unknown = parse(readFileSync(path.join(root, file), 'utf8'));
    if (!isRecord(parsed) || !isRecord(parsed.on)) throw new Error('missing workflow triggers');
    expect(parsed.name).toBe('Release gate (informative, does not decide a release)');
    expect(Object.keys(parsed.on)).toEqual(['workflow_dispatch']);
    expect(parsed.permissions).toEqual({ contents: 'read' });
    const jobs = loadJobs(file);
    expect(Object.keys(jobs)).toHaveLength(1);
    const job = Object.values(jobs)[0]!;
    expect(job.timeoutMinutes).toBe(90);
    expect(job.continueOnError).toBe(false);
    expect(job.steps.every(step => !step.continueOnError)).toBe(true);
    const commands = runs(job);
    expect(commands.some(command => command.includes('--publish') || command.includes('npm publish') || command.includes('pnpm publish'))).toBe(false);
    const checkoutAt = job.steps.findIndex(step => step.uses === 'actions/checkout@11d5960a326750d5838078e36cf38b85af677262');
    expect(checkoutAt).toBe(0);
    expect(job.steps[checkoutAt]?.with.ref).toBe('${{ github.sha }}');
    // The preparation of qualification.yml, in its order, then the gate itself.
    const at = (match: (step: Step) => boolean): number => job.steps.findIndex(match);
    const setup = at(step => step.uses === './.github/actions/setup-node-pnpm');
    const build = at(step => step.run === 'pnpm build');
    const readme = at(step => step.run === 'pnpm sync-readme');
    const pack = at(step => step.run?.includes('node scripts/ci/candidate.mjs --out') === true);
    const prepare = at(step => step.run?.includes('node scripts/ci/prepare-performance-baselines.mjs') === true);
    const gate = at(step => /node scripts\/ci\/qualify-performance\.mjs\s+--gate\b/.test(step.run ?? ''));
    const order = [checkoutAt, setup, build, readme, pack, prepare, gate];
    expect(order.every(index => index >= 0), JSON.stringify(order)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    // The gate command: `--gate`, the candidate the pack step wrote, an out directory, the baselines in the env.
    const packOut = /--out "([^"]+)"/.exec(job.steps[pack]?.run ?? '')?.[1];
    const gateStep = job.steps[gate]!;
    const gateRun = gateStep.run ?? '';
    const gateOut = /--out "([^"]+)"/.exec(gateRun)?.[1];
    expect(packOut).toBeDefined();
    expect(gateOut).toBeDefined();
    expect(gateRun).toContain(`--candidate "${packOut}/candidate.json"`);
    expect(gateRun).not.toContain('qualify.mjs');
    expect(gateStep.env['NEOSYRINGE_BASELINES']).toBeDefined();
    expect(job.steps[prepare]?.env['NEOSYRINGE_BASELINES']).toBe(gateStep.env['NEOSYRINGE_BASELINES']);
    // The evidence is uploaded even when the gate is red; budget.log sits at <out>/<group>/budget.log.
    const upload = job.steps.findIndex(step => step.uses?.startsWith('actions/upload-artifact@') === true);
    expect(upload).toBeGreaterThan(gate);
    expect(job.steps[upload]?.if).toBe('always()');
    expect(job.steps[upload]?.with.path).toBe(gateOut?.replace('$RUNNER_TEMP', '${{ runner.temp }}'));
  });

  it('release gate workflow is informative, with a summary step', () => {
    const file = '.github/workflows/release-gate.yml';
    const parsed: unknown = parse(readFileSync(path.join(root, file), 'utf8'));
    if (!isRecord(parsed)) throw new Error('missing workflow');
    expect(parsed.name).toBe('Release gate (informative, does not decide a release)');
    const job = Object.values(loadJobs(file))[0]!;
    const last = job.steps.at(-1)!;
    expect(last.if).toBe('always()');
    expect(last.run).toContain('$GITHUB_STEP_SUMMARY');
    expect(last.run).toContain('does not decide a release');
    expect(last.run).toContain('pnpm release:gate');
    // The summary comes after the gate and the upload of its evidence.
    const gate = job.steps.findIndex(step => /qualify-performance\.mjs\s+--gate\b/.test(step.run ?? ''));
    const upload = job.steps.findIndex(step => step.uses?.startsWith('actions/upload-artifact@') === true);
    expect(gate).toBeGreaterThanOrEqual(0);
    expect(upload).toBeGreaterThan(gate);
    expect(job.steps.length - 1).toBeGreaterThan(upload);
  });

  it('consumer-types job runs negative-ownership after negative', () => {
    const commands = runs(loadJobs('.github/workflows/ci.yml')['consumer-types']!);
    const negativeAt = commands.indexOf(
      'node scripts/ci/consumer-types.mjs tests/consumer-types/negative --expect-file expected-diagnostic.txt',
    );
    const ownershipAt = commands.indexOf(
      'node scripts/ci/consumer-types.mjs tests/consumer-types/negative-ownership --expect-file expected-diagnostic.txt',
    );
    expect(negativeAt).toBeGreaterThanOrEqual(0);
    expect(ownershipAt).toBeGreaterThan(negativeAt);
    const closedAt = commands.indexOf(
      'node scripts/ci/consumer-types.mjs tests/consumer-types/negative-closed --expect-file expected-diagnostic.txt',
    );
    expect(closedAt).toBeGreaterThan(ownershipAt);
  });

  it('E17-P12 consumer-types job checks the positive and negative fixtures on the packed archive after the paths run', () => {
    const commands = runs(loadJobs('.github/workflows/ci.yml')['consumer-types']!);
    const positive = 'node scripts/ci/consumer-types.mjs tests/consumer-types/positive';
    const negative = 'node scripts/ci/consumer-types.mjs tests/consumer-types/negative --expect-file expected-diagnostic.txt';
    const positivePacked = `${positive} --pack`;
    const negativePacked = `${negative} --pack`;
    expect(commands.indexOf(positivePacked), 'positive on the archive').toBeGreaterThan(commands.indexOf(positive));
    expect(commands.indexOf(negativePacked), 'negative on the archive').toBeGreaterThan(commands.indexOf(negative));
    expect(commands.filter((command) => command === positivePacked)).toHaveLength(1);
    expect(commands.filter((command) => command === negativePacked)).toHaveLength(1);
  });

  it('T21-P22 the disposable consumers run from the source and from the packed archive in ci, and from the source before a release', () => {
    const positive = 'node scripts/ci/consumer-types.mjs tests/consumer-types/positive-disposable';
    const negative = 'node scripts/ci/consumer-types.mjs tests/consumer-types/negative-disposable --expect-file expected-diagnostic.txt';
    const commands = runs(loadJobs('.github/workflows/ci.yml')['consumer-types']!);
    for (const command of [positive, `${positive} --pack`, negative, `${negative} --pack`]) {
      expect(commands.filter((candidate) => candidate === command), command).toHaveLength(1);
    }
    expect(commands.indexOf(`${positive} --pack`), 'positive-disposable on the archive').toBeGreaterThan(commands.indexOf(positive));
    expect(commands.indexOf(`${negative} --pack`), 'negative-disposable on the archive').toBeGreaterThan(commands.indexOf(negative));
    const release = releaseCommands();
    expect(release).toContain(positive);
    expect(release).toContain(negative);
  });

  it('G15-M2 the UI serialize consumers run from the source and from the packed archive in ci, and from the source before a release', () => {
    const positive = 'node scripts/ci/consumer-types.mjs tests/consumer-types/ui-serialize/positive --package ui';
    const negative = 'node scripts/ci/consumer-types.mjs tests/consumer-types/ui-serialize/negative --package ui --expect-file expected-diagnostic.txt';
    const commands = runs(loadJobs('.github/workflows/ci.yml')['consumer-types']!);
    for (const command of [positive, `${positive} --pack`, negative, `${negative} --pack`]) {
      expect(commands.filter((candidate) => candidate === command), command).toHaveLength(1);
    }
    const release = releaseCommands();
    for (const command of [positive, negative]) {
      expect(release.filter((candidate) => candidate === command), `release verify: ${command}`).toHaveLength(1);
    }
  });

  it('T15 distribution runs consumer-dist after check-dist', () => {
    const commands = runs(loadJobs('.github/workflows/ci.yml').distribution!);
    const checkAt = commands.indexOf('node scripts/ci/check-dist.mjs');
    const consumerAt = commands.findIndex((command) => command.startsWith('node scripts/ci/consumer-dist.mjs'));
    expect(checkAt).toBeGreaterThanOrEqual(0);
    expect(consumerAt).toBeGreaterThan(checkAt);
  });

  it('T15 distribution runs attw after the build', () => {
    const commands = runs(loadJobs('.github/workflows/ci.yml').distribution!);
    const buildAt = commands.indexOf('pnpm build');
    const attwAt = commands.indexOf('node scripts/ci/attw.mjs');
    expect(buildAt).toBeGreaterThanOrEqual(0);
    expect(attwAt).toBeGreaterThan(buildAt);
  });

  it('T15 distribution runs consumer-dist after check-dist on each TypeScript of the matrix', () => {
    const parsed: unknown = parse(readFileSync(path.join(root, '.github/workflows/ci.yml'), 'utf8'));
    if (!isRecord(parsed) || !isRecord(parsed.jobs) || !isRecord(parsed.jobs.distribution)) throw new Error('no distribution job');
    const job = parsed.jobs.distribution;
    const strategy = isRecord(job.strategy) ? job.strategy : {};
    const matrix = isRecord(strategy.matrix) ? strategy.matrix : {};
    expect(matrix.typescript).toEqual(['5.9.3', '6.0.3', '7.1.2']);
    expect(strategy['fail-fast']).toBe(false);
    const commands = runs(loadJobs('.github/workflows/ci.yml').distribution!);
    const checkAt = commands.indexOf('node scripts/ci/check-dist.mjs');
    const consumerAt = commands.indexOf('node scripts/ci/consumer-dist.mjs --typescript ${{ matrix.typescript }}');
    expect(checkAt).toBeGreaterThanOrEqual(0);
    expect(consumerAt).toBeGreaterThan(checkAt);
    expect(commands).toContain('node scripts/ci/consumer-dist.mjs --typescript 7.0.2');
  });

  it('contract suite in four jobs', () => {
    const jobs = loadJobs('.github/workflows/ci.yml');
    const command = 'pnpm --filter @djodjonx/neosyringe-core exec vitest run tests/compiler';
    // `test` (Node 22, 24, 26), `typescript-6` (the workspace TypeScript is 6.0.3), `typescript-7-1` (the same, with the 7.1.2 alias asserted)
    // and `distribution` (every leg of the matrix).
    for (const name of ['test', 'typescript-6', 'typescript-7-1', 'distribution']) {
      const job = jobs[name]!;
      const steps = job.steps.filter((step) => step.name === 'Compiler contract');
      expect(steps.map((step) => step.run), `${name}: one step named Compiler contract`).toEqual([command]);
      const buildAt = job.steps.findIndex((step) => step.run === 'pnpm build');
      expect(job.steps.findIndex((step) => step.name === 'Compiler contract'), `${name}: after the build`).toBeGreaterThan(buildAt);
      expect(steps[0]?.if, `${name}: no condition`).toBeUndefined();
      expect(steps[0]?.continueOnError, `${name}: no continue-on-error`).toBe(false);
    }
    // The classic run of a distribution leg is on the workspace TypeScript: the matrix only feeds consumer-dist.mjs.
    expect(runs(jobs.distribution!).filter((run) => run === command)).toHaveLength(1);
    // The native run needs the 7.1.2 alias of core, which every job installs with the workspace.
    const manifest = JSON.parse(readFileSync(path.join(root, 'packages/core/package.json'), 'utf8')) as { devDependencies: Record<string, string> };
    expect(manifest.devDependencies['typescript-native']).toBe('npm:typescript@7.1.2');
    // Windows runs the unit tests of every package, tests/compiler included, so the native binary is installed there too.
    expect(Object.keys(windowsJobs(jobs))).toEqual(WINDOWS_JOBS);
    expect(runs(jobs['windows-core']!)).toContain(WINDOWS_CORE_TEST);
    expect(runs(jobs['windows-packages']!)).toContain(WINDOWS_PACKAGES_TEST);
    expect(runs(jobs['windows-plugin']!)).toContain(WINDOWS_PLUGIN_TEST);
  });

  it('T13-A06 required aggregator', () => {
    const jobs = loadJobs('.github/workflows/ci.yml');
    const required = jobs.required;
    expect(required?.if).toBe('always()');
    expect(required?.needs).toEqual(REQUIRED_NEEDS);
    expect(runs(required!)).toContain('node scripts/ci/required-results.mjs');
    expect(runs(jobs['workflow-lint']!)).toContain('go run github.com/rhysd/actionlint/cmd/actionlint@v1.7.12 -shellcheck= -pyflakes=');
    expect(runs(jobs['test-ci']!)).toContain(TEST_CI_SHARD);
    // The check sits in the Lint step, not in a step of its own: a new line would move every line of ci.yml that the docs cite (B9 below).
    expect(runs(jobs.test!).some((command) => command.includes('node scripts/ci/no-unsafe-types.mjs --candidate-sources'))).toBe(true);

    const skipped = spawnSync(process.execPath, ['scripts/ci/required-results.mjs'], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, JOB_RESULTS: JSON.stringify({ security: { result: 'skipped' } }) },
    });
    expect(skipped.status).toBe(1);

    const invalidWorkflow = spawnSync(process.execPath, ['scripts/ci/required-results.mjs'], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, JOB_RESULTS: JSON.stringify({ test: { result: 'success' }, 'workflow-lint': { result: 'failure' } }) },
    });
    expect(invalidWorkflow.status).toBe(1);
    expect(invalidWorkflow.stderr).toContain('workflow-lint=failure');

    const success = spawnSync(process.execPath, ['scripts/ci/required-results.mjs'], {
      cwd: root,
      encoding: 'utf8',
      env: {
        ...process.env,
        JOB_RESULTS: JSON.stringify({
          test: { result: 'success' },
          security: { result: 'success' },
        }),
      },
    });
    expect(success.status).toBe(0);
  });

  it('typescript-6 job overrides TypeScript then builds, typechecks and runs the unit suites', () => {
    const job = loadJobs('.github/workflows/ci.yml')['typescript-6'];
    expect(job?.name).toBe('TypeScript 6 (Node 22)');
    if (!job) return;
    expect(job.runsOn).toBe('ubuntu-latest');
    const setup = job.steps.find((step) => step.uses === './.github/actions/setup-node-pnpm');
    expect(setup?.with['node-version']).toBe(22);
    const commands = runs(job);
    const overrideAt = commands.findIndex((command) => command.includes("typescript: 6.0.3") && command.includes('pnpm install --no-frozen-lockfile'));
    const buildAt = commands.indexOf('pnpm build');
    const typeAt = commands.indexOf('pnpm typecheck');
    const testAt = commands.indexOf(TS6_REST_TEST);
    expect(overrideAt).toBeGreaterThanOrEqual(0);
    expect(buildAt).toBeGreaterThan(overrideAt);
    expect(typeAt).toBeGreaterThan(buildAt);
    expect(testAt).toBeGreaterThan(typeAt);
    // The e2e suite on TypeScript 6 runs in `typescript-6-e2e`.
    expect(commands.filter((command) => command.includes('test:e2e'))).toEqual([]);
  });

  it('TypeScript 7.1 job is required', () => {
    const jobs = loadJobs('.github/workflows/ci.yml');
    const job = jobs['typescript-7-1'];
    expect(job?.name).toBe('TypeScript 7.1');
    if (!job) return;
    expect(jobs.required?.needs).toContain('typescript-7-1');
    expect(job.runsOn).toBe('ubuntu-latest');
    expect(job.steps.find((step) => step.uses === './.github/actions/setup-node-pnpm')?.with['node-version']).toBe(22);
    const commands = runs(job);
    const overrideAt = commands.findIndex((command) => command.includes('typescript: 6.0.3') && command.includes('pnpm install --no-frozen-lockfile'));
    const assertAt = commands.findIndex((command) => command.includes('typescript-native/package.json') && command.includes('7.1.2'));
    const buildAt = commands.indexOf('pnpm build');
    expect(overrideAt, 'the root typescript is 6.0.3').toBeGreaterThanOrEqual(0);
    expect(commands[overrideAt]).toContain('require(\'typescript\').version');
    expect(assertAt, 'the 7.1.2 alias is asserted').toBeGreaterThan(overrideAt);
    expect(buildAt).toBeGreaterThan(assertAt);
    const suites = [
      'pnpm --filter @djodjonx/neosyringe-core exec vitest run tests/compiler',
      'pnpm --filter @djodjonx/neosyringe-core exec vitest run tests/selectBinding.test.ts tests/typescriptSupport.test.ts',
      'pnpm --filter @djodjonx/neosyringe-plugin exec vitest run tests/tscGuard.test.ts tests/transformer7.test.ts',
      'node scripts/ci/consumer-dist.mjs --typescript 7.1.2',
    ];
    let previous = buildAt;
    for (const suite of suites) {
      const at = commands.indexOf(suite);
      expect(at, suite).toBeGreaterThan(previous);
      previous = at;
    }
    for (const step of job.steps.filter((one) => one.run !== undefined && suites.includes(one.run))) {
      expect(step.if, step.run).toBeUndefined();
      expect(step.continueOnError, step.run).toBe(false);
    }
  });

  it('newest patch', () => {
    const file = '.github/workflows/typescript-7-1-newest.yml';
    expect(Object.keys(workflowOn(file)).sort(), 'weekly and on demand only').toEqual(['schedule', 'workflow_dispatch']);
    expect((workflowOn(file).schedule as { cron: string }[]).map((entry) => entry.cron), 'once a week')
      .toEqual([expect.stringMatching(/^\d+ \d+ \* \* [0-6]$/)]);
    const jobs = Object.entries(loadJobs(file));
    expect(jobs).toHaveLength(1);
    const [id, job] = jobs[0]!;
    const ci = loadJobs('.github/workflows/ci.yml');
    expect(ci.required?.needs).not.toContain(id);
    expect(job.continueOnError).toBe(false);
    for (const step of job.steps) {
      expect(step.continueOnError, step.name).toBe(false);
      expect(step.if, step.name).toBeUndefined();
    }
    const uses = (steps: Step[]): (string | undefined)[] => steps.flatMap((step) => step.uses ?? []);
    expect(uses(job.steps), 'the pinned actions of the job TypeScript 7.1').toEqual(uses(ci['typescript-7-1']!.steps));
    const commands = runs(job);
    const expected = [
      'typescript: 6.0.3',
      'node scripts/ci/newest-typescript-patch.mjs',
      'pnpm --filter @djodjonx/neosyringe-core add --save-dev --ignore-scripts "typescript-native@npm:typescript@$TYPESCRIPT_PATCH"',
      'test "$(pnpm --filter @djodjonx/neosyringe-core exec node -p "require(\'typescript-native/package.json\').version")" = "$TYPESCRIPT_PATCH"',
      'pnpm build',
      'pnpm --filter @djodjonx/neosyringe-core exec vitest run tests/compiler tests/compilerSession',
      'pnpm --filter @djodjonx/neosyringe-cli exec vitest run tests/cli-on-ts71.test.ts',
      'pnpm exec vitest run tests/e2e/plugin-on-ts71.test.ts',
      'node scripts/ci/consumer-dist.mjs --typescript "$TYPESCRIPT_PATCH"',
    ];
    let previous = -1;
    for (const command of expected) {
      const at = commands.findIndex((one, index) => index > previous && one.includes(command));
      expect(at, command).toBeGreaterThan(previous);
      previous = at;
    }
  });

  it('TypeScript 7.1 job runs the CLI suite on 7.1.2 after the build', () => {
    const job = loadJobs('.github/workflows/ci.yml')['typescript-7-1'];
    expect(job?.name).toBe('TypeScript 7.1');
    if (!job) return;
    const commands = runs(job);
    const suite = 'pnpm --filter @djodjonx/neosyringe-cli exec vitest run tests/cli-on-ts71.test.ts';
    const buildAt = commands.indexOf('pnpm build');
    const suiteAt = commands.indexOf(suite);
    expect(buildAt).toBeGreaterThanOrEqual(0);
    expect(suiteAt, suite).toBeGreaterThan(buildAt);
    const step = job.steps.find((one) => one.run === suite);
    expect(step?.if, suite).toBeUndefined();
    expect(step?.continueOnError, suite).toBe(false);
  });

  it('typescript-7-1 runs the sandbox file, then the examples on 7.1.2 after its existing steps', () => {
    const job = loadJobs('.github/workflows/ci.yml')['typescript-7-1'];
    expect(job?.name).toBe('TypeScript 7.1');
    if (!job) return;
    const commands = runs(job);
    const existing = 'node scripts/ci/consumer-dist.mjs --typescript 7.1.2';
    const sandbox = 'pnpm exec vitest run tests/e2e/plugin-on-ts71.test.ts';
    const examples = 'NEOSYRINGE_EXPECT_BINDING=typescript-native pnpm exec vitest run tests/ci/setup-examples.test.ts -t "each example"';
    const existingAt = commands.indexOf(existing);
    expect(existingAt, existing).toBeGreaterThanOrEqual(0);
    expect(commands.indexOf(sandbox), sandbox).toBeGreaterThan(existingAt);
    expect(commands.indexOf(examples), examples).toBeGreaterThan(commands.indexOf(sandbox));
    for (const command of [sandbox, examples]) {
      const step = job.steps.find((one) => one.run === command);
      expect(step?.if, command).toBeUndefined();
      expect(step?.continueOnError, command).toBe(false);
    }
  });

  it('typescript-7-1 runs the extension suites on 7.1.2', () => {
    const job = loadJobs('.github/workflows/ci.yml')['typescript-7-1'];
    expect(job?.name).toBe('TypeScript 7.1');
    if (!job) return;
    const commands = runs(job);
    const suites = 'pnpm --filter neosyringe-vscode exec vitest run tests/compilerChoice.test.ts tests/diagnostics-on-ts71.test.ts';
    const examples = 'NEOSYRINGE_EXPECT_BINDING=typescript-native pnpm exec vitest run tests/ci/setup-examples.test.ts -t "each example"';
    expect(commands.indexOf(suites), suites).toBeGreaterThan(commands.indexOf(examples));
    expect(commands.indexOf(examples), examples).toBeGreaterThanOrEqual(0);
    expect(commands.indexOf(suites), 'after the build').toBeGreaterThan(commands.indexOf('pnpm build'));
    const step = job.steps.find((one) => one.run === suites);
    expect(step?.if, suites).toBeUndefined();
    expect(step?.continueOnError, suites).toBe(false);
  });

  it('typescript-7-1 links 7.1.2, checks the root, then runs the e2e suite', () => {
    const jobs = loadJobs('.github/workflows/ci.yml');
    expect(jobs['typescript-7-1']?.name).toBe('TypeScript 7.1');
    const link = 'for p in core unplugin cli; do ln -sfn "$(realpath packages/core/node_modules/typescript-native)" "packages/$p/node_modules/typescript"; done';
    const root = 'test "$(node -p "require(\'typescript\').version")" = 6.0.3';
    // The last steps of each job, in this order: the link, the check of the root, and in the e2e job the suite.
    for (const [key, tail] of [['typescript-7-1', [link, root]], ['typescript-7-1-e2e', [link, root, TS71_E2E]]] as const) {
      const job = jobs[key];
      expect(job, `ci.yml has no job ${key}`).toBeDefined();
      if (!job) continue;
      const last = job.steps.slice(-tail.length);
      expect(last.map((step) => step.run), key).toEqual(tail);
      expect(last[0]?.name, key).toBe('Link TypeScript 7.1.2');
      expect(runs(job).slice(0, -tail.length), `${key}: the build stays before the link`).toContain('pnpm build');
      for (const step of last) {
        expect(step.if, step.run).toBeUndefined();
        expect(step.continueOnError, step.run).toBe(false);
      }
    }
    expect(runs(jobs['typescript-7-1']!)).toContain('pnpm --filter neosyringe-vscode exec vitest run tests/compilerChoice.test.ts tests/diagnostics-on-ts71.test.ts');
  });

  it('consumer-types and typescript-6 jobs run the distinct scale commands', () => {
    const jobs = loadJobs('.github/workflows/ci.yml');
    const consumer = runs(jobs['consumer-types']!);
    for (const size of ['1100', '10000']) {
      expect(consumer, `source ${size}`).toContain(`node scripts/ci/consumer-types-scale.mjs ${size} --distinct`);
      expect(consumer, `pack ${size}`).toContain(`node scripts/ci/consumer-types-scale.mjs ${size} --distinct --pack`);
    }
    const six = runs(jobs['typescript-6']!);
    const overrideAt = six.findIndex((command) => command.includes('typescript: 6.0.3') && command.includes('pnpm install --no-frozen-lockfile'));
    const buildAt = six.indexOf('pnpm build');
    const scaleAt = six.findIndex((command) => command.includes('node scripts/ci/consumer-types-scale.mjs 10000 --distinct'));
    expect(scaleAt).toBeGreaterThan(buildAt);
    expect(buildAt).toBeGreaterThan(overrideAt);
    expect(six[scaleAt]).toContain('6.0.3');
  });

  it('historical migration job is informative and not required', () => {
    const jobs = loadJobs('.github/workflows/ci.yml');
    const job = jobs['historical-migration'];
    expect(job?.continueOnError).toBe(true);
    expect(job?.timeoutMinutes).toBe(20);
    expect(jobs.required?.needs ?? []).not.toContain('historical-migration');
  });

  it('T13-A06 jobs that run repo scripts check out first', () => {
    const files = ['.github/workflows/ci.yml', '.github/workflows/release.yml', '.github/workflows/qualification.yml'];
    for (const file of files) {
      const jobs = loadJobs(file);
      for (const [name, job] of Object.entries(jobs)) {
        const checkoutAt = job.steps.findIndex((step) => step.uses?.startsWith('actions/checkout') === true);
        for (const [index, step] of job.steps.entries()) {
          const command = step.run ?? '';
          if (!command.startsWith('node scripts/') && !command.startsWith('pnpm ')) continue;
          expect(checkoutAt, `${file} ${name}`).toBeGreaterThanOrEqual(0);
          expect(checkoutAt, `${file} ${name}`).toBeLessThan(index);
        }
      }
    }
  });

  it('B9 test matrix is 22, 24, 26', () => {
    const parsed: unknown = parse(readFileSync(path.join(root, '.github/workflows/ci.yml'), 'utf8'));
    if (!isRecord(parsed) || !isRecord(parsed.jobs)) throw new Error('no jobs in ci.yml');
    const test = parsed.jobs.test;
    if (!isRecord(test) || !isRecord(test.strategy) || !isRecord(test.strategy.matrix)) throw new Error('the test job has no matrix');
    expect(test.strategy.matrix['node-version']).toEqual([22, 24, 26]);
    expect(test.strategy['fail-fast']).toBe(false);
    // contributing/release/compatibility.md cites this line.
    expect(readFileSync(path.join(root, '.github/workflows/ci.yml'), 'utf8').split('\n')[14]).toBe('        node-version: [22, 24, 26]');
  });

  it('B9 no workflow names Node 20', () => {
    const dir = path.join(root, '.github/workflows');
    const found: string[] = [];
    for (const file of readdirSync(dir).filter((name) => name.endsWith('.yml')).sort()) {
      readFileSync(path.join(dir, file), 'utf8').split('\n').forEach((line, index) => {
        if (/node-version:\s*['"]?20\b|==\s*['"]?20\b|\[\s*20\s*[,\]]/.test(line)) found.push(`${file}:${index + 1}: ${line.trim()}`);
      });
    }
    expect(found).toEqual([]);
  });

  it('B9 coverage is uploaded from Node 22', () => {
    const jobs = loadJobs('.github/workflows/ci.yml');
    const upload = (key: string) => jobs[key]?.steps.find((step) => step.uses?.startsWith('codecov/codecov-action') === true);
    expect(upload('test')?.if).toBe('matrix.node-version == 22');
    // The merge job has no matrix: it is pinned to Node 22 by its setup.
    expect(upload('test-core-coverage')?.uses).toBe(CODECOV);
    expect(upload('test-core-coverage')?.if).toBeUndefined();
    expect(jobs['test-core-coverage']?.steps.find((step) => step.uses === SETUP)?.with['node-version']).toBe(22);
  });

  it('B9 no current page states a Node 20 CI matrix or floor', () => {
    const pattern = /20\/22\/24|\[20, 22, 24\]|Node 20(,| et| and) (Node )?22|Node 20 was not run|>=20|node-version: '?20'?/;
    const files = [
      ...['docs/guide', 'docs/tools', 'docs/recipes'].flatMap((dir) => readdirSync(path.join(root, dir)).filter((name) => name.endsWith('.md')).map((name) => `${dir}/${name}`)),
      'contributing/release/compatibility.md',
      'contributing/benchmarks/G15-light-loading.md',
      'RELEASE.md',
    ];
    const found: string[] = [];
    for (const file of files) {
      readFileSync(path.join(root, file), 'utf8').split('\n').forEach((line, index) => {
        if (pattern.test(line)) found.push(`${file}:${index + 1}`);
      });
    }
    expect(found).toEqual([]);
  });

  it('B9 every continue-on-error is allow-listed and carries a same-line reason', () => {
    // A new continue-on-error fails here until it is added with the reason of its line.
    const allowed: Record<string, string[]> = {
      '.github/workflows/ci.yml': ['historical-migration'],
      '.github/workflows/release.yml': ['Publish to VS Code Marketplace'],
      '.github/workflows/vscode-release.yml': ['Publish to VS Code Marketplace'],
      '.github/workflows/benchmark.yml': ['Compare'],
    };
    const found: Record<string, string[]> = {};
    for (const file of readdirSync(path.join(root, '.github/workflows')).filter((name) => name.endsWith('.yml')).sort()) {
      const relative = `.github/workflows/${file}`;
      const lines = readFileSync(path.join(root, relative), 'utf8').split('\n');
      lines.forEach((line, index) => {
        if (!/^\s*continue-on-error:/.test(line)) return;
        expect(line, `${relative}:${index + 1}`).toMatch(/^\s*continue-on-error: true # continue-on-error: \S.{19,}$/);
        // The owner is the nearest `- name:` above the line, or the job key when the line sits in the job itself.
        let owner = '';
        for (let at = index; at >= 0; at -= 1) {
          const named = /^\s*- name: (.+)$/.exec(lines[at] ?? '');
          const job = /^ {2}([\w-]+):\s*$/.exec(lines[at] ?? '');
          if (/^ {4}continue-on-error:/.test(line) && job) {
            owner = job[1] ?? '';
            break;
          }
          if (named && /^ {8}continue-on-error:/.test(line)) {
            owner = named[1] ?? '';
            break;
          }
        }
        (found[relative] ??= []).push(owner);
      });
    }
    expect(found).toEqual(allowed);
  });

  it('B9 the workflow lines that docs cite still hold what they cite', () => {
    const ci = readFileSync(path.join(root, '.github/workflows/ci.yml'), 'utf8').split('\n');
    expect(ci[11]).toBe('    runs-on: ubuntu-latest');
    expect(ci[14]).toContain('node-version:');
    expect(ci[58]).toBe('        run: pnpm audit --prod --audit-level=high --ignore-registry-errors');
    expect(ci[73]).toBe('          node-version: 22');
    expect(ci[234]).toMatch(/^\s+continue-on-error: true # continue-on-error: /);
  });

  it('windows work is split in four parallel jobs, each with checkout, setup and build', () => {
    const jobs = loadJobs('.github/workflows/ci.yml');
    expect(jobs.windows).toBeUndefined();
    expect(Object.keys(windowsJobs(jobs))).toEqual(WINDOWS_JOBS);
    const names = ['Windows core (Node 22, ${{ matrix.shard }}/2)', 'Windows packages (Node 22)', 'Windows e2e (Node 22, ${{ matrix.shard }}/2)', 'Windows plugin (Node 22)'];
    for (const [index, key] of WINDOWS_JOBS.entries()) {
      const job = jobs[key]!;
      expect(job.name, key).toBe(names[index]);
      expect(job.runsOn, key).toBe('windows-latest');
      expect(job.needs, `${key}: runs in parallel, needs nothing`).toEqual([]);
      const checkoutAt = job.steps.findIndex((step) => step.uses === CHECKOUT);
      const setupAt = job.steps.findIndex((step) => step.uses === './.github/actions/setup-node-pnpm');
      const firstRunAt = job.steps.findIndex((step) => step.run !== undefined);
      expect(checkoutAt, `${key}: checkout`).toBeGreaterThanOrEqual(0);
      expect(setupAt, `${key}: setup after checkout`).toBeGreaterThan(checkoutAt);
      expect(String(job.steps[setupAt]?.with['node-version']), key).toBe('22');
      expect(firstRunAt, `${key}: first run after setup`).toBeGreaterThan(setupAt);
      expect(job.steps[firstRunAt]?.run, `${key}: first run`).toBe('pnpm build');
    }
  });

  it('the windows jobs together run every package test, e2e and the installed archives once', () => {
    const jobs = loadJobs('.github/workflows/ci.yml');
    expect(Object.keys(windowsJobs(jobs))).toEqual(WINDOWS_JOBS);
    expect(runs(jobs['windows-core']!)).toEqual(['pnpm build', WINDOWS_CORE_TEST]);
    expect(runs(jobs['windows-packages']!)).toEqual(['pnpm build', WINDOWS_PACKAGES_TEST]);
    expect(runs(jobs['windows-plugin']!)).toEqual(['pnpm build', WINDOWS_PLUGIN_TEST]);
    expect(runs(jobs['windows-e2e']!)).toEqual(['pnpm build', E2E_SHARD, 'node scripts/ci/consumer-dist.mjs']);
    const names = packageNames();
    expect(names).toContain('@djodjonx/neosyringe-core');
    for (const name of names) {
      const selectedBy = ['windows-core', 'windows-packages', 'windows-plugin'].filter((key) =>
        runs(jobs[key]!).some((command) => / run test(?=\s|$)/.test(command) && filterSelects(command, name)),
      );
      const expected = name === '@djodjonx/neosyringe-core' ? 'windows-core' : name === '@djodjonx/neosyringe-plugin' ? 'windows-plugin' : 'windows-packages';
      expect(selectedBy, name).toEqual([expected]);
    }
    const all = Object.values(windowsJobs(jobs)).flatMap(runs);
    expect(all.filter((command) => command === E2E_SHARD)).toHaveLength(1);
    expect(all.filter((command) => command === 'node scripts/ci/consumer-dist.mjs')).toHaveLength(1);
  });

  it('every windows job has timeout-minutes at most 30 and no continue-on-error', () => {
    const jobs = loadJobs('.github/workflows/ci.yml');
    expect(Object.keys(windowsJobs(jobs))).toEqual(WINDOWS_JOBS);
    for (const [key, job] of Object.entries(windowsJobs(jobs))) {
      expect(job.timeoutMinutes, key).toBeDefined();
      expect(job.timeoutMinutes ?? Infinity, key).toBeLessThanOrEqual(30);
      expect(job.continueOnError, key).toBe(false);
      expect(job.steps.every((step) => step.continueOnError === false), `${key}: steps`).toBe(true);
    }
    const conditions = jobs['windows-e2e']!.steps.filter((item) => item.run === E2E_SHARD || item.run === 'node scripts/ci/consumer-dist.mjs').map((step) => step.if);
    expect(conditions).toEqual(['${{ !cancelled() }}', '${{ !cancelled() && matrix.shard == 1 }}']);
  });

  it('required needs every windows job and fails when one of them fails', () => {
    const jobs = loadJobs('.github/workflows/ci.yml');
    expect(jobs.required?.needs).toEqual(REQUIRED_NEEDS);
    const needs = jobs.required?.needs ?? [];
    const results = (override: Record<string, string>): string =>
      JSON.stringify(Object.fromEntries(needs.map((key) => [key, { result: override[key] ?? 'success' }])));
    const run = (value: string) => spawnSync(process.execPath, ['scripts/ci/required-results.mjs'], { cwd: root, encoding: 'utf8', env: { ...process.env, JOB_RESULTS: value } });
    expect(run(results({})).status).toBe(0);
    for (const key of WINDOWS_JOBS) {
      const failed = run(results({ [key]: 'failure' }));
      expect(failed.status, `${key} failure`).toBe(1);
      expect(failed.stderr, `${key} failure`).toContain(`${key}=failure`);
      expect(run(results({ [key]: 'skipped' })).status, `${key} skipped`).toBe(1);
    }
  });

  it('the compatibility page names every windows job and the commands it runs', () => {
    const jobs = loadJobs('.github/workflows/ci.yml');
    const compatibility = readFileSync(path.join(root, 'contributing/release/compatibility.md'), 'utf8');
    const support = readFileSync(path.join(root, 'contributing/release/production-support.md'), 'utf8');
    const denial = 'No file under `.github/workflows` sets `windows-latest`.';
    expect(Object.keys(windowsJobs(jobs))).toEqual(WINDOWS_JOBS);
    for (const [file, page] of [['compatibility.md', compatibility], ['production-support.md', support]] as const) {
      expect(windowsPageProblems(jobs, page), file).toEqual([]);
      for (const key of WINDOWS_JOBS) {
        expect(page, `${file}: job ${key}`).toContain(`\`${key}\``);
        expect(page, `${file}: lines of ${key}`).toContain(`\`.github/workflows/ci.yml:${jobLines(key)}\``);
      }
    }
    // Both sides: the denial is refused once per windows job, a page that drops a command is refused, and a page with no windows job asks for no step.
    expect(windowsPageProblems(jobs, `${compatibility}\n${denial}`)).toEqual(
      WINDOWS_JOBS.map((key) => `the page says no workflow sets windows-latest, job ${key} does`),
    );
    expect(windowsPageProblems(jobs, compatibility.replace('`node scripts/ci/consumer-dist.mjs`', ''))).toEqual([
      'job windows-e2e runs `node scripts/ci/consumer-dist.mjs`, the page does not name it',
    ]);
    const withoutWindows = Object.fromEntries(Object.entries(jobs).filter(([, job]) => job.runsOn !== 'windows-latest'));
    expect(windowsPageProblems(withoutWindows, denial)).toEqual([]);
  });

  it('windows full step sequence, one per job', () => {
    const jobs = loadJobs('.github/workflows/ci.yml');
    const sequence = (key: string) => jobs[key]?.steps.map((step) => step.uses ?? step.run);
    const head = [CHECKOUT, './.github/actions/setup-node-pnpm', 'pnpm build'];
    expect(sequence('windows-core')).toEqual([...head, WINDOWS_CORE_TEST]);
    expect(sequence('windows-packages')).toEqual([...head, WINDOWS_PACKAGES_TEST]);
    expect(sequence('windows-e2e')).toEqual([...head, E2E_SHARD, 'node scripts/ci/consumer-dist.mjs']);
    expect(sequence('windows-plugin')).toEqual([...head, WINDOWS_PLUGIN_TEST]);
  });

  it('windows e2e step runs even when the build or an earlier step fails', () => {
    const e2e = loadJobs('.github/workflows/ci.yml')['windows-e2e']?.steps.find((step) => step.run === E2E_SHARD);
    expect(e2e?.run).toBe(E2E_SHARD);
    expect(e2e?.if).toBe('${{ !cancelled() }}');
  });

  it('pr-title job is required and runs on push and pull_request', () => {
    const jobs = loadJobs('.github/workflows/ci.yml');
    expect(jobs.required?.needs).toContain('pr-title');
    expect(jobs['pr-title']?.if).toBeUndefined();
    const checkout = jobs['pr-title']?.steps.find((step) => step.uses === 'actions/checkout@11d5960a326750d5838078e36cf38b85af677262');
    expect(checkout?.with['fetch-depth']).toBe(0);
    const text = readFileSync(path.join(root, '.github/workflows/ci.yml'), 'utf8');
    const start = text.indexOf('\n  pr-title:\n');
    expect(start).toBeGreaterThan(0);
    const job = text.slice(start);
    expect(job).toContain('github.event.pull_request.title');
    expect(job).toContain('node scripts/ci/pr-title.mjs --base "$PR_BASE" --head "$HEAD_SHA" --title "$PR_TITLE"');
    expect(job).toContain('node scripts/ci/pr-title.mjs --push --base "$PUSH_BEFORE" --head "$HEAD_SHA" --title "$(git log -1 --format=%s)"');
    const parsed: unknown = parse(text);
    if (!isRecord(parsed) || !isRecord(parsed.jobs)) throw new Error('no jobs in ci.yml');
    const prTitle = parsed.jobs['pr-title'];
    if (!isRecord(prTitle) || !Array.isArray(prTitle.steps)) throw new Error('pr-title has no steps');
    const check = prTitle.steps.find((step) => isRecord(step) && step.name === 'Check the title');
    if (!isRecord(check) || !isRecord(check.env)) throw new Error('pr-title has no title check');
    expect(check.env.PR_BASE).toBe('${{ github.event.pull_request.base.sha }}');
    expect(check.env.PUSH_BEFORE).toBe('${{ github.event.before }}');
  });

  it('docs job runs pnpm docs:build, check-urls.mjs, then the visual check', () => {
    const jobs = loadJobs('.github/workflows/ci.yml');
    const docs = jobs.docs;
    expect(docs, 'ci.yml has no job docs').toBeDefined();
    expect(docs?.name).toBe('Docs');
    expect(runs(docs!)).toEqual([
      'pnpm docs:build',
      'node scripts/docs/check-urls.mjs docs/.vitepress/dist',
      'pnpm exec playwright install --with-deps chromium',
      'pnpm test:docs-visual',
      'pnpm test:webview',
      'node scripts/docs/visual-check.mjs docs/.vitepress/dist --out docs-visual',
    ]);
    const setup = docs?.steps.find((step) => step.uses === './.github/actions/setup-node-pnpm');
    expect(String(setup?.with['node-version'])).toBe('22');
    expect(docs?.if).toBeUndefined();
    expect(docs?.continueOnError).toBe(false);
  });

  it('both runtime jobs install TypeScript 6.0.3', () => {
    const jobs = loadJobs('.github/workflows/ci.yml');

    for (const [name, suite] of [['bun', 'tests/bun/'], ['direct-run', 'tests/direct/']] as const) {
      const steps = jobs[name]?.steps ?? [];
      const install = steps.findIndex((step) => step.run === INSTALL_TYPESCRIPT_6);
      const test = steps.findIndex((step) => step.run?.includes(`vitest run ${suite}`));
      expect(install, `${name} installs TypeScript 6.0.3`).toBeGreaterThanOrEqual(0);
      expect(install, name).toBeLessThan(test);
      expect(steps[test]?.env.NEOSYRINGE_TYPESCRIPT_6, name).toBe(TYPESCRIPT_6_FOLDER);
    }
  });

  it('the direct-run job is required', () => {
    const file = '.github/workflows/ci.yml';
    const jobs = loadJobs(file);
    const job = jobs['direct-run'];
    expect(job, 'ci.yml has no job direct-run').toBeDefined();
    const parsed: unknown = parse(readFileSync(path.join(root, file), 'utf8'));
    const raw = isRecord(parsed) && isRecord(parsed.jobs) && isRecord(parsed.jobs['direct-run']) ? parsed.jobs['direct-run'] : {};
    expect(raw.strategy).toEqual({
      'fail-fast': false,
      matrix: {
        include: [
          { runtime: 'deno', versions: '2.6.3 2.8.3 2.9.9' },
          { runtime: 'node', versions: '22.17.1 22.18.0 26.15.1' },
        ],
      },
    });
    expect(job?.name).toBe('Direct run (${{ matrix.runtime }})');
    expect(job?.runsOn).toBe('ubuntu-latest');
    expect(job?.if).toBeUndefined();
    expect(job?.continueOnError).toBe(false);
    expect(job?.steps.some((step) => step.continueOnError || step.if !== undefined)).toBe(false);
    expect(job?.timeoutMinutes).toBeGreaterThan(0);
    const commands = runs(job!);
    expect(commands.slice(0, -1)).toEqual(['pnpm build', INSTALL_TYPESCRIPT_6]);
    expect(job?.steps.at(-1)?.env).toEqual({ RUNTIME: '${{ matrix.runtime }}', VERSIONS: '${{ matrix.versions }}', NEOSYRINGE_TYPESCRIPT_6: TYPESCRIPT_6_FOLDER });
    const needs = jobs.required!.needs;
    expect(needs.slice(needs.indexOf('direct-run'), needs.indexOf('direct-run') + 3)).toEqual(['direct-run', 'bun', 'docs']);
    expect(Object.keys(jobs).slice(-3)).toEqual(['direct-run', 'bun', 'examples']);
    // The last step, run with a fake npm and pnpm: each version is installed and tested, and one failure fails the step.
    if (process.platform === 'win32') return;
    const script = job?.steps.at(-1)?.run ?? '';
    const directory = mkdtempSync(path.join(tmpdir(), 'direct-run-step-'));
    try {
      const log = path.join(directory, 'log');
      writeFileSync(path.join(directory, 'npm'), `#!/bin/sh\necho "npm $*" >> "${log}"\n`);
      // The suite of the first version fails: the step runs the next ones and still fails.
      writeFileSync(path.join(directory, 'pnpm'), `#!/bin/sh\necho "pnpm $* $NEOSYRINGE_RUNTIME $NEOSYRINGE_EXPECT_RUNTIME $NEOSYRINGE_RUNTIME_BIN" >> "${log}"\ntest "$NEOSYRINGE_EXPECT_RUNTIME" != 2.6.3\n`);
      for (const tool of ['npm', 'pnpm']) chmodSync(path.join(directory, tool), 0o755);

      const ran = spawnSync('bash', ['-e', '-c', script], {
        encoding: 'utf8',
        env: { PATH: `${directory}:${process.env.PATH ?? ''}`, RUNNER_TEMP: '/tmp/runner', RUNTIME: 'deno', VERSIONS: '2.6.3 2.8.3' },
      });

      expect(ran.status, ran.stderr).toBe(1);
      expect(readFileSync(log, 'utf8').trim().split('\n')).toEqual(['2.6.3', '2.8.3'].flatMap((version) => [
        `npm install --prefix /tmp/runner/deno-${version} deno@${version}`,
        `pnpm exec vitest run tests/direct/ deno ${version} /tmp/runner/deno-${version}/node_modules/.bin/deno`,
      ]));
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('the bun job runs on Bun 1.2.22 and 1.5.0 and is required', () => {
    const jobs = loadJobs('.github/workflows/ci.yml');
    const bun = jobs.bun;
    expect(bun, 'ci.yml has no job bun').toBeDefined();
    const parsed: unknown = parse(readFileSync(path.join(root, '.github/workflows/ci.yml'), 'utf8'));
    const raw = isRecord(parsed) && isRecord(parsed.jobs) && isRecord(parsed.jobs.bun) ? parsed.jobs.bun : {};
    expect(raw.strategy).toEqual({ 'fail-fast': false, matrix: { bun: ['1.2.22', '1.5.0'] } });
    expect(bun?.name).toBe('Bun (${{ matrix.bun }})');
    expect(bun?.runsOn).toBe('ubuntu-latest');
    expect(bun?.if).toBeUndefined();
    expect(bun?.continueOnError).toBe(false);
    expect(bun?.steps.some((step) => step.continueOnError || step.if !== undefined)).toBe(false);
    expect(bun?.timeoutMinutes).toBeGreaterThan(0);
    expect(runs(bun!)).toEqual(['npm install --global bun@${{ matrix.bun }}', 'pnpm build', INSTALL_TYPESCRIPT_6, 'pnpm exec vitest run tests/bun/']);
    expect(bun?.steps.at(-1)?.env).toEqual({ NEOSYRINGE_EXPECT_BUN: '${{ matrix.bun }}', NEOSYRINGE_TYPESCRIPT_6: TYPESCRIPT_6_FOLDER });
    const needs = jobs.required?.needs ?? [];
    expect(needs.slice(needs.indexOf('bun'), needs.indexOf('bun') + 2)).toEqual(['bun', 'docs']);
    expect(Object.keys(jobs).slice(-2)).toEqual(['bun', 'examples']);
  });

  it('examples job builds the packages then runs the framework examples, outside required, no continue-on-error', () => {
    const jobs = loadJobs('.github/workflows/ci.yml');
    const examples = jobs.examples;
    expect(examples, 'ci.yml has no job examples').toBeDefined();
    // The last job: the lines of ci.yml that docs cite (B9) all sit above it.
    expect(Object.keys(jobs).at(-1)).toBe('examples');
    expect(examples?.name).toBe('Framework examples');
    expect(examples?.runsOn).toBe('ubuntu-latest');
    expect(examples?.timeoutMinutes).toBeGreaterThan(0);
    expect(examples?.continueOnError).toBe(false);
    expect(examples?.steps.some((step) => step.continueOnError)).toBe(false);
    expect(examples?.steps[0]?.uses).toMatch(/^actions\/checkout@[0-9a-f]{40}/);
    const setup = examples?.steps.find((step) => step.uses === './.github/actions/setup-node-pnpm');
    expect(String(setup?.with['node-version'])).toBe('22');
    const commands = runs(examples!);
    expect(commands).toContain('pnpm test:examples');
    expect(commands.indexOf('pnpm build')).toBeGreaterThanOrEqual(0);
    expect(commands.indexOf('pnpm build')).toBeLessThan(commands.indexOf('pnpm test:examples'));
    expect(jobs.required?.needs).not.toContain('examples');
  });

  it('required.needs ends with docs', () => {
    const needs = loadJobs('.github/workflows/ci.yml').required?.needs ?? [];
    expect(needs.at(-1)).toBe('docs');
  });

  it('test:ci runs in one job, on Node 22, after the build, with no condition', () => {
    const jobs = loadJobs('.github/workflows/ci.yml');
    const found = Object.entries(jobs).flatMap(([key, job]) => runs(job).filter((run) => run.includes('test:ci')).map((run) => [key, run]));
    expect(found).toEqual([['test-ci', TEST_CI_SHARD]]);
    const job = jobs['test-ci']!;
    expect(job.if, 'job condition').toBeUndefined();
    expect(job.continueOnError, 'job continue-on-error').toBe(false);
    expect(job.steps.filter((step) => step.if !== undefined || step.continueOnError), 'conditional steps').toEqual([]);
    expect(String(job.steps.find((step) => step.uses === './.github/actions/setup-node-pnpm')?.with['node-version'])).toBe('22');
    const commands = runs(job);
    expect(commands.indexOf('pnpm build')).toBeGreaterThanOrEqual(0);
    expect(commands.indexOf(TEST_CI_SHARD)).toBeGreaterThan(commands.indexOf('pnpm build'));
  });

  it('the coverage jobs select each package once on Node 22, 24 and 26', () => {
    const jobs = loadJobs('.github/workflows/ci.yml');
    const covering = Object.entries(jobs).flatMap(([key, job]) => runs(job).filter((run) => /--coverage|test:coverage/.test(run)).map((run) => [key, run]));
    expect(covering).toEqual([
      ['test', PACKAGES_COVERAGE], ['test-core', CORE_SHARD_COVERAGE], ['test-core-coverage', CORE_MERGE],
      ['test-plugin', PLUGIN_SHARD_COVERAGE], ['test-plugin-coverage', PLUGIN_MERGE],
    ]);
    const names = packageNames();
    expect(names).toContain('@djodjonx/neosyringe-core');
    for (const name of names) {
      const selectedBy = covering.filter(([, run]) => filterSelects(run ?? '', name)).map(([key]) => key);
      const expected = name === '@djodjonx/neosyringe-core' ? ['test-core', 'test-core-coverage']
        : name === '@djodjonx/neosyringe-plugin' ? ['test-plugin', 'test-plugin-coverage'] : ['test'];
      expect(selectedBy, name).toEqual(expected);
    }
    const raw = rawWorkflow('.github/workflows/ci.yml').jobs as Record<string, { strategy?: unknown }>;
    expect(raw.test?.strategy).toEqual({ matrix: { 'node-version': [22, 24, 26] }, 'fail-fast': false });
    expect([...new Set(coreLegs().map((leg) => leg.split(':')[0]))]).toEqual(['22', '24', '26']);
    for (const key of ['test', 'test-core', 'test-core-coverage', 'test-plugin', 'test-plugin-coverage']) {
      const job = jobs[key]!;
      expect(job.if, `${key}: job condition`).toBeUndefined();
      expect(job.continueOnError, `${key}: job continue-on-error`).toBe(false);
      expect(job.steps.filter((step) => step.continueOnError), `${key}: steps continue-on-error`).toEqual([]);
      const setup = job.steps.find((step) => step.uses === SETUP);
      expect(setup?.with['node-version'], key).toBe(key.endsWith('-coverage') ? 22 : '${{ matrix.node-version }}');
      const coverage = covering.find(([name]) => name === key)?.[1] ?? '';
      const step = job.steps.find((item) => item.run === coverage);
      expect(step?.if, `${key}: coverage step`).toBe(key === 'test-core' || key === 'test-plugin' ? 'matrix.node-version == 22' : undefined);
      const buildAt = runs(job).indexOf('pnpm build');
      expect(buildAt, `${key}: build`).toBeGreaterThanOrEqual(0);
      expect(runs(job).indexOf(coverage), `${key}: coverage after the build`).toBeGreaterThan(buildAt);
    }
    expect(runs(jobs.test!)).toEqual([
      'pnpm build',
      'pnpm --filter @djodjonx/neosyringe-core exec vitest run tests/compiler',
      'pnpm lint && node scripts/ci/no-unsafe-types.mjs --candidate-sources',
      'pnpm typecheck',
      PACKAGES_COVERAGE,
    ]);
  });

  it('the coverage jobs upload to Codecov from Node 22 with no files input', () => {
    const raw = rawWorkflow('.github/workflows/ci.yml').jobs as Record<string, { steps: Array<{ run?: string; uses?: string; if?: string; with?: unknown }> }>;
    const uploading = Object.entries(raw).flatMap(([key, job]) => job.steps.filter((step) => step.uses?.startsWith('codecov/')).map(() => key));
    expect(uploading).toEqual(COVERAGE_JOBS);
    for (const key of COVERAGE_JOBS) {
      const steps = raw[key]!.steps;
      const at = steps.findIndex((step) => step.uses?.startsWith('codecov/'));
      expect(steps[at]?.uses, key).toBe(CODECOV);
      expect(steps[at]?.if, key).toBe(key === 'test' ? 'matrix.node-version == 22' : undefined);
      expect(steps[at]?.with, key).toEqual({ fail_ci_if_error: false });
      const coverageRun = { test: PACKAGES_COVERAGE, 'test-core-coverage': CORE_MERGE, 'test-plugin-coverage': PLUGIN_MERGE }[key];
      const coverageAt = steps.findIndex((step) => step.run === coverageRun);
      expect(coverageAt, `${key}: coverage run`).toBeGreaterThanOrEqual(0);
      expect(at, `${key}: after the coverage run`).toBeGreaterThan(coverageAt);
    }
  });

  it('required needs every job but the informative ones, test-core and test-ci included', async () => {
    const jobs = loadJobs('.github/workflows/ci.yml');
    const needs = jobs.required?.needs ?? [];
    expect(needs).toContain('test-core');
    expect(needs).toContain('test-ci');
    const needed = Object.keys(jobs).filter((key) => !['historical-migration', 'examples', 'required'].includes(key));
    expect([...needs].sort()).toEqual(needed.sort());
    expect(needs.at(-1)).toBe('docs');
    expect(jobs.required?.if).toBe('always()');
    // Side by side: one script per job and per result, in series, passes the 5 s of a test.
    const run = async (override: Record<string, string>) => {
      const child = spawn(process.execPath, ['scripts/ci/required-results.mjs'], {
        cwd: root,
        env: { ...process.env, JOB_RESULTS: JSON.stringify(Object.fromEntries(needs.map((key) => [key, { result: override[key] ?? 'success' }]))) },
      });
      let stderr = '';
      child.stderr.setEncoding('utf8').on('data', (chunk: string) => (stderr += chunk));
      const [status] = (await once(child, 'close')) as [number | null];
      return { status, stderr };
    };
    expect((await run({})).status).toBe(0);
    await Promise.all(needs.map(async (key) => {
      for (const result of ['failure', 'cancelled', 'skipped']) {
        const ran = await run({ [key]: result });
        expect(ran.status, `${key} ${result}`).toBe(1);
        expect(ran.stderr, `${key} ${result}`).toContain(`${key}=${result}`);
      }
    }));
  });

  it('one run per pull request head, a push to main is never cancelled', () => {
    const workflow = rawWorkflow('.github/workflows/ci.yml');
    // A push has no pull request number: its group is its own run id, so nothing cancels or queues it.
    expect(workflow.concurrency).toEqual({ group: 'ci-${{ github.event.pull_request.number || github.run_id }}', 'cancel-in-progress': true });
    const on = workflow.on as { pull_request: { types: string[] } };
    expect(on.pull_request.types).toContain('edited');
  });

  it('the pages name the jobs that run the coverage suites and test:ci', () => {
    const compatibility = 'contributing/release/compatibility.md';
    const ledger = JSON.parse(readFileSync(path.join(root, 'contributing/release/qualification-ledger.json'), 'utf8')) as { entries: Array<{ id: string; missing?: string }> };
    const cite = (key: string, text: string) => `.github/workflows/ci.yml:${ciLine(key, text)}\``;
    const packagesRun = () => cite('test', `run: ${PACKAGES_COVERAGE}`);
    const coreRun = () => cite('test-core', `run: ${CORE_SHARD_COVERAGE}`);
    const coreMerge = () => cite('test-core-coverage', `run: ${CORE_MERGE}`);
    const coreMatrix = () =>
      `.github/workflows/ci.yml:${ciLine('test-core', 'matrix:')}-${ciLine('test-core', '- { node-version: 26, shard: 2, shards: 2 }')}`;
    const contracts = () => cite('test-ci', `run: ${TEST_CI_SHARD}`);

    const tested = pageLine(compatibility, '- Node 22, Node 24 and Node 26 on `ubuntu-latest`');
    const whatRuns = pageLine(compatibility, '- What CI runs.');
    for (const line of [tested, whatRuns]) {
      for (const key of ['test', 'test-core', 'test-core-coverage', 'test-ci']) expect(line).toContain(`\`${key}\``);
      expect(line).toContain(coreRun());
      expect(line).toContain(coreMerge());
    }
    expect(tested).toContain(packagesRun());
    expect(tested).toContain(contracts());

    const runtime = pageLine(compatibility, '- What the runtime needs. `await using` itself');
    expect(runtime).toContain('`test-core`');
    expect(runtime).toContain(coreMatrix());

    const size = pageLine('contributing/benchmarks/size-budget.md', 'It runs in the required job');
    expect(size).toContain('`test-ci`');

    const coldImport = pageLine('contributing/benchmarks/G15-light-loading.md', 'The cold-import test loads the plugin');
    expect(coldImport).toContain('`test-ci`');
    expect(coldImport).toContain('Node 22 only');
    expect(coldImport).not.toContain('Node 22, 24 and 26');

    const composition = pageLine('contributing/release/qualification.md', 'The proof `integration-composition` runs');
    expect(composition).toContain('`test-core`');
    expect(composition).toContain(coreRun());

    const unit = ledger.entries.find((entry) => entry.id === 'unit')?.missing ?? '';
    expect(unit).toContain('`test-core`');
    expect(unit).toContain('`test`');
    expect(unit).toContain(`.github/workflows/ci.yml:${ciLine('test-core', `run: ${CORE_SHARD_COVERAGE}`)}`);
    expect(unit).toContain(`.github/workflows/ci.yml:${ciLine('test-core-coverage', `run: ${CORE_MERGE}`)}`);
    expect(unit).toContain(`.github/workflows/ci.yml:${ciLine('test', `run: ${PACKAGES_COVERAGE}`)}`);
    expect(unit).toContain(`.github/workflows/ci.yml:${ciLine('test-plugin-coverage', `run: ${PLUGIN_MERGE}`)}`);
  });

  it('pr-title push step passes --push to the script', () => {
    const text = readFileSync(path.join(root, '.github/workflows/ci.yml'), 'utf8');
    const job = text.slice(text.indexOf('\n  pr-title:\n'));
    expect(job).toContain('node scripts/ci/pr-title.mjs --push --base "$PUSH_BEFORE" --head "$HEAD_SHA" --title "$(git log -1 --format=%s)"');
    expect(job).toContain('node scripts/ci/pr-title.mjs --base "$PR_BASE" --head "$HEAD_SHA" --title "$PR_TITLE"');
    expect(job).not.toContain('node scripts/ci/pr-title.mjs --push --base "$PR_BASE"');
  });

  it('pull_request types include edited', () => {
    const parsed: unknown = parse(readFileSync(path.join(root, '.github/workflows/ci.yml'), 'utf8'));
    if (!isRecord(parsed) || !isRecord(parsed.on) || !isRecord(parsed.on.pull_request)) {
      throw new Error('ci.yml has no pull_request trigger');
    }
    expect(parsed.on.pull_request.branches).toEqual(['main']);
    expect(parsed.on.pull_request.types).toContain('edited');
  });

  it('release-please bumps a minor for breaking pre-1.0 changes', () => {
    const config: unknown = JSON.parse(readFileSync(path.join(root, 'release-please-config.json'), 'utf8'));
    if (!isRecord(config)) throw new Error('release-please-config.json is not an object');
    expect(config['bump-minor-pre-major']).toBe(true);
  });

  it('core alone is versioned always-bump-minor', () => {
    const config: unknown = JSON.parse(readFileSync(path.join(root, 'release-please-config.json'), 'utf8'));
    if (!isRecord(config) || !isRecord(config.packages)) throw new Error('release-please config has no packages');
    expect('versioning' in config, 'the root').toBe(false);
    const versioned = Object.entries(config.packages).flatMap(([name, entry]) =>
      isRecord(entry) && 'versioning' in entry ? [[name, entry.versioning]] : [],
    );
    expect(versioned).toEqual([['packages/core', 'always-bump-minor']]);
    const release = readFileSync(path.join(root, 'RELEASE.md'), 'utf8');
    const section = release.slice(release.indexOf('\n## 3.'), release.indexOf('\n## 4.'));
    const rule = section.split('\n').filter((line) => line.includes('`"versioning": "always-bump-minor"`'));
    expect(rule, 'the rule of core').toHaveLength(1);
    expect(rule[0]).toContain('un `fix` donne aussi une version mineure');
  });

  it('release-please config keeps no release-as at or below the manifest', () => {
    const config: unknown = JSON.parse(readFileSync(path.join(root, 'release-please-config.json'), 'utf8'));
    const manifest: unknown = JSON.parse(readFileSync(path.join(root, '.release-please-manifest.json'), 'utf8'));
    expect(() => assertReleaseAsAboveManifest(config, manifest)).not.toThrow();
  });

  it('a release-as equal to the manifest version throws with the package and both versions', () => {
    const manifest = { 'packages/core': '4.0.0' };
    const config = { packages: { 'packages/core': { 'release-as': '4.0.0' } } };
    expect(() => assertReleaseAsAboveManifest(config, manifest)).toThrow(/packages\/core.*4\.0\.0.*4\.0\.0/);
    const other = { packages: { 'packages/cli': { 'release-as': '0.5.0' } } };
    expect(() => assertReleaseAsAboveManifest(other, { 'packages/cli': '0.5.0' })).toThrow(/packages\/cli/);
  });

  it('a release-as compares major, minor and patch as numbers', () => {
    const pin = (version: string, manifestVersion: string): void =>
      assertReleaseAsAboveManifest({ packages: { p: { 'release-as': version } } }, { p: manifestVersion });
    expect(() => pin('0.5.0', '0.4.6')).not.toThrow();
    expect(() => pin('0.10.0', '0.9.0')).not.toThrow();
    expect(() => pin('1.0.0', '0.9.9')).not.toThrow();
    expect(() => pin('1.2.4', '1.2.3')).not.toThrow();
    expect(() => pin('1.3.3', '1.2.3')).not.toThrow();
    expect(() => pin('2.2.3', '1.2.3')).not.toThrow();
    expect(() => pin('0.4.9', '0.5.0')).toThrow(/p.*0\.4\.9.*0\.5\.0/);
    expect(() => pin('0.2.3', '1.2.3')).toThrow(/1\.2\.3/);
    expect(() => pin('1.1.3', '1.2.3')).toThrow(/1\.1\.3/);
    expect(() => pin('1.2.2', '1.2.3')).toThrow(/1\.2\.2/);
  });

  it('no pin and an empty packages pass, a malformed release-as throws', () => {
    expect(() => assertReleaseAsAboveManifest({ packages: {} }, {})).not.toThrow();
    expect(() =>
      assertReleaseAsAboveManifest({ packages: { p: { 'package-name': 'p' }, q: {} } }, { p: '1.0.0', q: '2.0.0' }),
    ).not.toThrow();
    for (const bad of ['4.0', '4.0.0.1', 'v4.0.0', '4.0.x', '', '4.0.0-rc.1']) {
      expect(() => assertReleaseAsAboveManifest({ packages: { p: { 'release-as': bad } } }, { p: '1.0.0' }), bad).toThrow(/p/);
    }
    expect(() => assertReleaseAsAboveManifest({ packages: { p: { 'release-as': 4 } } }, { p: '1.0.0' })).toThrow(/p/);
  });

  it('RELEASE.md no longer lists the six release-as pins and states the rule', () => {
    const text = readFileSync(path.join(root, 'RELEASE.md'), 'utf8');
    expect(text).not.toContain('Versions fixées pour la ligne B');
    const rows = text.split('\n').filter((line) => line.startsWith('| `packages/'));
    expect(rows).toEqual([]);
    expect(text).toContain('2026-12-17');
    expect(text).toContain('strictement supérieur');
  });

  it('windows jobs fail visibly: no continue-on-error', () => {
    const jobs = loadJobs('.github/workflows/ci.yml');
    for (const key of WINDOWS_JOBS) {
      expect(jobs[key], key).toBeDefined();
      expect(jobs[key]?.continueOnError, key).toBe(false);
      expect((jobs[key]?.steps ?? []).length, key).toBeGreaterThan(0);
      expect(jobs[key]?.steps.every((step) => step.continueOnError === false), key).toBe(true);
    }
  });

  it('release accepts a manual sha and stages on next', () => {
    const on = workflowOn('.github/workflows/release.yml');
    expect(on.workflow_run).toBeDefined();
    const dispatch = on.workflow_dispatch;
    expect(isRecord(dispatch) && isRecord(dispatch.inputs) && isRecord(dispatch.inputs.sha)).toBe(true);
    const jobs = loadJobs('.github/workflows/release.yml');
    const publishRun = runs(jobs.publish!).join('\n');
    expect(publishRun).toContain('--tag next');
    expect(publishRun).not.toContain('--tag latest');
    expect(jobs.verify?.if).toContain("github.event_name == 'workflow_dispatch'");
    expect(jobs.publish?.if).toContain("github.event_name == 'workflow_dispatch'");
    expect(jobs['release-please']?.if).toContain("github.event_name == 'workflow_dispatch'");
    const releaseStep = jobs['release-please']?.steps.find((step) => step.uses === 'googleapis/release-please-action@5c625bfb5d1ff62eadeeb3772007f7f66fdcf071');
    expect(releaseStep?.if).toBe("github.event_name == 'workflow_run' && steps.main.outputs.unmoved == 'true'");
    const sha = '${{ inputs.sha || needs.release-please.outputs.release_sha }}';
    const uploadName = jobs.verify?.steps.find((step) => step.name === 'Upload qualified release')?.with.name;
    const downloadName = jobs.publish?.steps.find((step) => step.uses === 'actions/download-artifact@d3f86a106a0bac45b974a628896c90dbdf5c8093')?.with.name;
    const verifySha = jobs.verify?.steps.find((step) => step.env.SOURCE_SHA !== undefined)?.env.SOURCE_SHA;
    const publishSha = jobs.publish?.steps.find((step) => step.env.SOURCE_SHA !== undefined)?.env.SOURCE_SHA;
    expect(uploadName).toBe(`qualified-release-${sha}`);
    expect(downloadName).toBe(`qualified-release-${sha}`);
    expect(verifySha).toBe(sha);
    expect(publishSha).toBe(sha);
    const verifyRef = jobs.verify?.steps.find((step) => step.uses === 'actions/checkout@11d5960a326750d5838078e36cf38b85af677262')?.with.ref;
    const publishRef = jobs.publish?.steps.find((step) => step.uses === 'actions/checkout@11d5960a326750d5838078e36cf38b85af677262')?.with.ref;
    expect(String(verifyRef)).toContain('inputs.sha');
    expect(String(publishRef)).toContain('inputs.sha');
    expect(jobs['publish-vscode']?.if ?? '').not.toContain('workflow_dispatch');
  });

  it('promote moves latest manually for the six packages', () => {
    expect(Object.keys(workflowOn('.github/workflows/promote.yml'))).toEqual(['workflow_dispatch']);
    const command = runs(loadJobs('.github/workflows/promote.yml').promote!).join('\n');
    expect(command).toContain('npm dist-tag add "$name@$version" latest');
    for (const dir of ['neosyringe', 'core', 'unplugin', 'cli', 'lsp', 'ui']) expect(command).toContain(dir);
  });

  it('the docs deploy is triggered by a call or a manual dispatch only', () => {
    expect(Object.keys(workflowOn(DOCS_WORKFLOW)).sort()).toEqual(['workflow_call', 'workflow_dispatch']);
  });

  it('both docs deploy triggers require a ref with no default', () => {
    const on = workflowOn(DOCS_WORKFLOW);
    for (const name of ['workflow_call', 'workflow_dispatch']) {
      const trigger = on[name];
      const inputs = isRecord(trigger) && isRecord(trigger.inputs) ? trigger.inputs : {};
      const ref = isRecord(inputs.ref) ? inputs.ref : {};
      expect({ type: ref.type, required: ref.required, hasDefault: 'default' in ref }, name).toEqual({
        type: 'string',
        required: true,
        hasDefault: false,
      });
    }
  });

  it('the docs build checks out the ref input', () => {
    const jobs = loadJobs(DOCS_WORKFLOW);
    const checkout = jobs.build?.steps.find((step) => step.uses === CHECKOUT);
    expect(checkout?.with).toEqual({ ref: '${{ inputs.ref }}', 'fetch-depth': 0 });
    const raw = rawWorkflow(DOCS_WORKFLOW);
    const rawJobs = isRecord(raw.jobs) ? raw.jobs : {};
    const deploy = isRecord(rawJobs.deploy) ? rawJobs.deploy : {};
    expect(isRecord(deploy.environment) ? deploy.environment.name : deploy.environment).toBe('github-pages');
    expect(raw.concurrency).toEqual({ group: 'pages', 'cancel-in-progress': false });
  });

  it('Promote deploys the docs of the promoted ref after promote succeeds', () => {
    const callers = docsCallers();
    expect(callers).toHaveLength(1);
    const [name, job] = callers[0]!;
    expect(job.with).toEqual({ ref: '${{ inputs.ref }}' });
    const jobs = loadJobs(PROMOTE_WORKFLOW);
    expect(reaches(jobs, name, 'promote')).toBe(true);
    for (const status of ['always()', 'failure()', 'cancelled()']) expect(String(job.if ?? ''), status).not.toContain(status);
  });

  it('only the docs job of Promote may write pages', () => {
    const callers = docsCallers();
    expect(callers).toHaveLength(1);
    expect(callers[0]![1].permissions).toEqual(PAGES_PERMISSIONS);
    const promote = rawWorkflow(PROMOTE_WORKFLOW);
    expect(promote.permissions).toEqual({ contents: 'read' });
    const jobs = isRecord(promote.jobs) ? promote.jobs : {};
    expect(Object.keys(jobs)).toEqual(['promote', callers[0]![0]]);
    expect(isRecord(jobs.promote) && 'permissions' in jobs.promote).toBe(false);
    // A manual dispatch has no caller to grant them: the deploy workflow declares them itself.
    expect(rawWorkflow(DOCS_WORKFLOW).permissions).toEqual(PAGES_PERMISSIONS);
  });

  it('RELEASE.md says how the docs site is deployed and cites true lines', () => {
    const release = readFileSync(path.join(root, 'RELEASE.md'), 'utf8');
    const start = release.indexOf('\n## Staging et promotion');
    expect(start).toBeGreaterThanOrEqual(0);
    const section = release.slice(start, release.indexOf('\n## ', start + 1));
    const lines = section.split('\n');

    const promoted = lines.find((line) => line.startsWith('Quand le staging convient')) ?? '';
    for (const words of ['`Promote`', 'depuis `main`', 'déploie le site', 'ref promu']) expect(promoted).toContain(words);
    const manual = lines.find((line) => line.includes('documentation seule entre deux releases')) ?? '';
    for (const words of ['à la main', `\`${DOCS_WORKFLOW}\``, 'sur `main`', 'ref à publier']) expect(manual).toContain(words);

    const cites = [...section.matchAll(/(\.github\/workflows\/(?:promote|docs|release)\.yml):(\d+)(?:-(\d+))?/g)].map((match) => {
      const file = match[1]!;
      const from = Number(match[2]);
      const to = match[3] === undefined ? from : Number(match[3]);
      return { file, from, to, text: linesOf(file, from, to) };
    });
    const checks: Array<[string, string[]]> = [
      [PROMOTE_WORKFLOW, ['workflow_dispatch:', 'ref:', 'required: true']],
      [PROMOTE_WORKFLOW, ['for dir in', 'npm dist-tag add "$name@$version" latest']],
      [PROMOTE_WORKFLOW, ['needs: promote', `uses: ./${DOCS_WORKFLOW}`, 'ref: ${{ inputs.ref }}']],
      [DOCS_WORKFLOW, ['workflow_dispatch:', 'ref:', 'required: true']],
      ['.github/workflows/release.yml', ['--tag next']],
    ];
    const holds = (cite: (typeof cites)[number], [file, parts]: (typeof checks)[number]) =>
      cite.file === file && parts.every((part) => cite.text.includes(part));
    for (const check of checks) expect(cites.some((cite) => holds(cite, check)), `${check[0]} ${check[1].join(' | ')}`).toBe(true);
    for (const cite of cites) expect(checks.some((check) => holds(cite, check)), `${cite.file}:${cite.from}-${cite.to}`).toBe(true);
  });

  it('#71 AC1 security job gates the production audit', () => {
    const security = loadJobs('.github/workflows/ci.yml').security;
    expect(security).toBeDefined();
    const audit = security?.steps.find((step) => step.run === 'pnpm audit --prod --audit-level=high --ignore-registry-errors');
    expect(audit?.run).toBe('pnpm audit --prod --audit-level=high --ignore-registry-errors');
    expect(security?.continueOnError).toBe(false);
    expect(security?.steps.every((step) => step.continueOnError === false)).toBe(true);
  });

  it('#71 AC3 audit.yml audits every dependency on schedule and manual only', () => {
    const file = '.github/workflows/audit.yml';
    expect(Object.keys(workflowOn(file)).sort()).toEqual(['schedule', 'workflow_dispatch']);
    const jobs = loadJobs(file);
    const lines = Object.values(jobs).flatMap((job) => runs(job).flatMap((command) => command.split('\n')));
    expect(lines.some((line) => line.trim() === 'pnpm audit --audit-level=high')).toBe(true);
    expect(lines.some((line) => line.includes('--prod'))).toBe(false);
    const required = loadJobs('.github/workflows/ci.yml').required?.needs ?? [];
    for (const id of Object.keys(jobs)) expect(required, id).not.toContain(id);
  });

  it('#71 AC4 every ignored advisory in audit.yml carries a same-line reason', () => {
    const file = path.join(root, '.github/workflows/audit.yml');
    const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
    expect(text).toContain('ignores=(');
    expect(ignoresWithoutReason(text)).toEqual([]);
    expect(ignoresWithoutReason('ignores=(\n)')).toEqual([]);
    expect(ignoresWithoutReason('ignores=(\n  GHSA-0000-0000-0000\n)')).toEqual(['  GHSA-0000-0000-0000']);
    const command = runs(loadJobs('.github/workflows/audit.yml').audit!).join('\n');
    const configAt = command.indexOf('pnpm.auditConfig.ignoreGhsas');
    const auditAt = command.indexOf('pnpm audit --audit-level=high');
    expect(configAt).toBeGreaterThanOrEqual(0);
    expect(auditAt).toBeGreaterThan(configAt);
  });

  it('the weekly audit ignores the dev server advisory and not the parse5 one', () => {
    const command = runs(loadJobs('.github/workflows/audit.yml').audit!).join('\n');
    const block = /ignores=\(\n([\s\S]*?)\n\s*\)/.exec(command)?.[1] ?? '';
    // The first token of each entry line: an id quoted in a reason comment is not an ignore.
    const ids = block.split('\n').map((line) => line.trim().split(/\s+/)[0]);
    expect(ids).toContain('GHSA-587h-7wmj-h5pm');
    expect(ids).toContain('GHSA-p4f5-76q4-ffq7');
    expect(ids).not.toContain('GHSA-wp8c-jm64-5g84');
  });

  it('the lockfile holds no parse5 affected by GHSA-wp8c-jm64-5g84', () => {
    const lock = parse(readFileSync(path.join(root, 'pnpm-lock.yaml'), 'utf8')) as { packages: Record<string, unknown> };
    const versions = Object.keys(lock.packages).flatMap((key) => (key.startsWith('parse5@') ? [key.slice('parse5@'.length)] : []));
    expect(versions.length).toBeGreaterThan(0);
    // Affected range of the advisory: >=7.0.0 <8.1.1.
    const affected = versions.filter((version) => {
      const [major, minor, patch] = version.split('.').map(Number) as [number, number, number];
      return major === 7 || (major === 8 && (minor < 1 || (minor === 1 && patch < 1)));
    });
    expect(affected).toEqual([]);
  });

  it('the lockfile holds no es-toolkit affected by GHSA-mc5p-3gj7-h877', () => {
    const lock = parse(readFileSync(path.join(root, 'pnpm-lock.yaml'), 'utf8')) as { packages: Record<string, unknown> };
    const versions = Object.keys(lock.packages).flatMap((key) => (key.startsWith('es-toolkit@') ? [key.slice('es-toolkit@'.length)] : []));
    expect(versions.length).toBeGreaterThan(0);
    // Patched in 1.53.1. A version that is not a stable X.Y.Z counts as affected.
    const affected = versions.filter((version) => {
      const parsed = parseVersion(version);
      if (parsed === null) return true;
      const [major, minor, patch] = parsed;
      return major < 1 || (major === 1 && (minor < 53 || (minor === 53 && patch < 1)));
    });
    expect(affected).toEqual([]);
  });

  it('#71 AC5 Required checks fail and name windows', () => {
    const needs = loadJobs('.github/workflows/ci.yml').required?.needs ?? [];
    const run = (value: Record<string, { result: string }>) =>
      spawnSync(process.execPath, ['scripts/ci/required-results.mjs'], { cwd: root, encoding: 'utf8', env: { ...process.env, JOB_RESULTS: JSON.stringify(value) } });
    const green = {
      test: { result: 'success' },
      security: { result: 'success' },
      e2e: { result: 'success' },
      'consumer-types': { result: 'success' },
      distribution: { result: 'success' },
      'typescript-6': { result: 'success' },
      'workflow-lint': { result: 'success' },
      'pr-title': { result: 'success' },
      ...Object.fromEntries(WINDOWS_JOBS.map((key) => [key, { result: 'success' }])),
    };
    expect(run(green).status).toBe(0);
    for (const key of WINDOWS_JOBS) {
      expect(needs, key).toContain(key);
      const failure = run({ [key]: { result: 'failure' }, test: { result: 'success' } });
      expect(failure.status, key).toBe(1);
      expect(failure.stderr, key).toContain(`${key}=failure`);
      expect(run({ [key]: { result: 'skipped' } }).status, `${key} skipped`).toBe(1);
    }
  });

  it('#71 AC6 every third-party action is pinned by commit', () => {
    const files = readdirSync(path.join(root, '.github/workflows'))
      .filter((name) => name.endsWith('.yml'))
      .map((name) => `.github/workflows/${name}`);
    files.push('.github/actions/setup-node-pnpm/action.yml');
    const usesLine = /^\s*(?:-\s+)?uses:\s*(\S+)(.*)$/;
    for (const file of files) {
      const lines = readFileSync(path.join(root, file), 'utf8').split('\n');
      for (const [index, line] of lines.entries()) {
        const match = usesLine.exec(line);
        if (!match) continue;
        const ref = match[1] ?? '';
        if (ref.startsWith('./')) continue;
        expect(ref, `${file}:${index + 1}`).toMatch(/@[0-9a-f]{40}$/);
        expect(match[2], `${file}:${index + 1}`).toMatch(/^\s+# v\d+$/);
      }
    }
  });

  it('#71 AC7 release workflows run vsce and ovsx from the lockfile', () => {
    const files = readdirSync(path.join(root, '.github/workflows')).filter((name) => name.endsWith('.yml'));
    for (const name of files) {
      const file = `.github/workflows/${name}`;
      for (const job of Object.values(loadJobs(file))) {
        for (const command of runs(job)) expect(command, file).not.toContain('npx ');
      }
    }
    const release = runs(loadJobs('.github/workflows/release.yml')['publish-vscode']!).join('\n');
    const manual = runs(loadJobs('.github/workflows/vscode-release.yml')['publish-vscode']!).join('\n');
    for (const command of [release, manual]) {
      expect(command).toContain('pnpm exec vsce package --no-dependencies');
      expect(command.split('\n').some((line) => line.trimStart().startsWith('pnpm exec ovsx publish'))).toBe(true);
    }
    const manifest: unknown = JSON.parse(readFileSync(path.join(root, 'packages/vscode-extension/package.json'), 'utf8'));
    if (!isRecord(manifest) || !isRecord(manifest.devDependencies)) throw new Error('vscode-extension has no devDependencies');
    expect(typeof manifest.devDependencies.ovsx).toBe('string');
  });
});

/** Lines whose ignore would hide an advisory without a written reason. */
function ignoresWithoutReason(text: string): string[] {
  const bad: string[] = [];
  let inArray = false;
  for (const line of text.split('\n')) {
    const flag = line.includes('--ignore');
    if (!inArray) {
      if (line.includes('ignores=(')) inArray = true;
      if (flag) bad.push(line);
      continue;
    }
    if (/^\s*\)$/.test(line)) {
      inArray = false;
      if (flag) bad.push(line);
      continue;
    }
    if (line.trim() === '') continue;
    if (flag || !/^\s*GHSA(-[0-9a-z]{4}){3} # \S.{19,}$/.test(line)) bad.push(line);
  }
  return bad;
}

/** The non-empty lines of a run script, with a backslash continuation joined to its line. */
function scriptLines(run: string): string[] {
  return run
    .replace(/\\\n\s*/g, ' ')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
}

/** The lines `from`..`to` (1-based, inclusive) of a repo file, joined. */
function linesOf(file: string, from: number, to: number): string {
  return readFileSync(path.join(root, file), 'utf8').split('\n').slice(from - 1, to).join('\n');
}

function releaseMdSection4(): string {
  const text = readFileSync(path.join(root, 'RELEASE.md'), 'utf8');
  const start = text.indexOf('## 4.');
  const end = text.indexOf('\n## ', start + 1);
  return text.slice(start, end < 0 ? undefined : end);
}

interface Citation {
  from: number;
  to: number;
  text: string;
}

function releaseCitations(text: string): Citation[] {
  const out: Citation[] = [];
  for (const match of text.matchAll(/\.github\/workflows\/release\.yml:(\d+)(?:-(\d+))?/g)) {
    const from = Number(match[1]);
    const to = match[2] === undefined ? from : Number(match[2]);
    out.push({ from, to, text: linesOf('.github/workflows/release.yml', from, to) });
  }
  return out;
}

describe('EXAMPLES-BUMP-PR release workflow', () => {
  it('EXAMPLES-BUMP-PR marketplace step skips with a notice when VSCE_TOKEN is empty', () => {
    const step = loadJobs('.github/workflows/release.yml')['publish-vscode']?.steps.find((candidate) => candidate.name === 'Publish to VS Code Marketplace');
    expect(step).toBeDefined();
    expect(step!.continueOnError).toBe(true);
    const run = step!.run ?? '';
    expect(run).toContain('vsce publish');
    expect(run.indexOf('VSCE_TOKEN')).toBeGreaterThanOrEqual(0);
    expect(run.indexOf('VSCE_TOKEN')).toBeLessThan(run.indexOf('VSIX='));
    const dir = mkdtempSync(path.join(tmpdir(), 'vsce-guard-'));
    try {
      writeFileSync(path.join(dir, 'a.vsix'), '');
      const log = path.join(dir, 'pnpm.log');
      const bin = path.join(dir, 'bin');
      mkdirSync(bin);
      writeFileSync(path.join(bin, 'pnpm'), `#!/bin/sh\necho "$@" >> "${log}"\n`);
      chmodSync(path.join(bin, 'pnpm'), 0o755);
      const exec = (token: string) => spawnSync('bash', ['-e', '-c', run], {
        cwd: dir,
        encoding: 'utf8',
        env: { ...process.env, PATH: `${bin}:${process.env.PATH ?? ''}`, VSCE_TOKEN: token },
      });
      const skipped = exec('');
      expect(skipped.stdout).toContain('::notice::VSCE_TOKEN is not set; skipping the VS Code Marketplace publication');
      expect(skipped.status).toBe(0);
      expect(existsSync(log)).toBe(false);
      const published = exec('x');
      expect(published.status).toBe(0);
      expect(readFileSync(log, 'utf8')).toContain('exec vsce publish');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('EXAMPLES-JOB-REMOVAL release workflow', () => {
  it('EXAMPLES-JOB-REMOVAL no job of release.yml pushes a branch or opens a pull request', () => {
    const found = Object.entries(loadJobs('.github/workflows/release.yml')).flatMap(([name, job]) =>
      job.steps
        .flatMap((step) => scriptLines(step.run ?? ''))
        .filter((line) => /\bgit\s+push\b|\bgh\s+pr\s+create\b/.test(line))
        .map((line) => `${name}: ${line}`),
    );
    expect(found).toEqual([]);
  });

  it('EXAMPLES-JOB-REMOVAL nothing names update-examples any more', () => {
    const listed = spawnSync('git', ['ls-files', '-z', '--', 'scripts'], { cwd: root, encoding: 'utf8' });
    expect(listed.status).toBe(0);
    const scripts = listed.stdout.split('\0').filter((file) => file !== '');
    expect(scripts.length).toBeGreaterThan(0);
    const files = ['.github/workflows/release.yml', 'package.json', 'RELEASE.md', ...scripts];
    const found = files.filter((file) => file.includes('update-examples') || readFileSync(path.join(root, file), 'utf8').includes('update-examples'));
    expect(found).toEqual([]);
  });

  it('EXAMPLES-JOB-REMOVAL release.yml keeps its four other jobs', () => {
    const jobs = loadJobs('.github/workflows/release.yml');
    expect(Object.keys(jobs)).toEqual(['release-please', 'verify', 'publish', 'publish-vscode']);
    expect(jobs['publish-vscode']?.needs).toEqual(['release-please', 'verify']);
    expect(jobs['publish-vscode']?.if).toBe("needs.release-please.outputs.vscode_released == 'true' || inputs.target == 'vscode'");
  });

  it('EXAMPLES-JOB-REMOVAL RELEASE.md section 3 says how the examples follow a release', () => {
    const text = readFileSync(path.join(root, 'RELEASE.md'), 'utf8');
    const section = text.slice(text.indexOf('\n## 3.'), text.indexOf('\n## 4.'));
    const expected = [
      'release-please',
      'les versions des exemples',
      'dans la pull request de release',
      '`extra-files`',
      'Personne ne les modifie à la main',
      'Un nouvel exemple demande ses entrées',
      '`tests/ci/example-pins.test.ts` nomme celle qui manque',
    ];
    const paragraphs = section.split(/\n\s*\n/).filter((paragraph) => paragraph.includes('`extra-files`'));
    expect(paragraphs, 'the paragraph of the examples').toHaveLength(1);
    for (const words of expected) expect(paragraphs[0]).toContain(words);
  });

  it('EXAMPLES-JOB-REMOVAL RELEASE.md section 4 cites true release.yml lines', () => {
    const section = releaseMdSection4();
    const vscode = section.split('\n').find((line) => line.startsWith('| `publish-vscode`')) ?? '';
    expect(vscode).toContain('uniquement si');
    expect(vscode).toContain('`VSCE_TOKEN`');
    expect(vscode).toContain('Open VSX');

    const vscodeChecks: Array<(cite: Citation) => boolean> = [
      (cite) => cite.text.includes('vscode_released'),
      (cite) => cite.text.split('\n').at(-1)!.includes('vsce publish'),
      (cite) => cite.text.includes('continue-on-error: true'),
    ];
    const vscodeCites = releaseCitations(vscode);
    for (const check of vscodeChecks) expect(vscodeCites.some(check), vscode).toBe(true);
    for (const cite of vscodeCites) expect(vscodeChecks.some((check) => check(cite)), `publish-vscode ${cite.from}-${cite.to}`).toBe(true);

    const secrets = section.split('\n').find((line) => line.startsWith('Secrets utilisés')) ?? '';
    const named = [...secrets.matchAll(/`(\w+)` \(([^)]*)\)/g)];
    expect(named.map((match) => match[1])).toEqual(['RELEASE_PLEASE_TOKEN', 'NPM_TOKEN', 'OVSX_TOKEN', 'VSCE_TOKEN']);
    for (const match of named) {
      const cites = releaseCitations(match[2]!);
      expect(cites.length, match[1]).toBeGreaterThan(0);
      for (const cite of cites) expect(cite.text, `${match[1]} ${cite.from}`).toContain(`secrets.${match[1]}`);
      if (match[1] === 'RELEASE_PLEASE_TOKEN') expect(cites).toHaveLength(1);
    }
  });
});

const RELEASE_WORKFLOW = '.github/workflows/release.yml';
/** H, the commit of the CI run that triggered Release, and R, the commit release-please released. */
const TRIGGER_SHA = 'a'.repeat(40);
const RELEASED_SHA = 'b'.repeat(40);
const REPOSITORY = 'owner/repo';
const JOB_TOKEN = 'job-token';

function truthy(value: unknown): boolean {
  return value !== null && value !== undefined && value !== false && value !== 0 && value !== '';
}

function expressionText(value: unknown): string {
  return value === null || value === undefined ? '' : String(value);
}

/** `==` of GitHub Actions: strings ignore case, two different types are compared as numbers. */
function looseEqual(left: unknown, right: unknown): boolean {
  if (typeof left === 'string' && typeof right === 'string') return left.toLowerCase() === right.toLowerCase();
  const number = (value: unknown): number => (value === null || value === undefined ? 0 : Number(value));
  return left === right || number(left) === number(right);
}

/** The part of the GitHub Actions expressions that release.yml uses. An unknown name is null, as on GitHub. */
function evaluate(expression: string, context: Record<string, unknown>): unknown {
  const tokens: string[] = expression.match(/'(?:[^']|'')*'|==|!=|&&|\|\||\d+|[A-Za-z_][A-Za-z0-9_-]*|\S/g) ?? [];
  let at = 0;
  const peek = (): string | undefined => tokens[at];
  const next = (): string => {
    const token = tokens[at++];
    if (token === undefined) throw new Error(`unfinished expression: ${expression}`);
    return token;
  };
  const take = (wanted: string): void => {
    if (next() !== wanted) throw new Error(`expected ${wanted} in: ${expression}`);
  };
  const member = (value: unknown, key: unknown): unknown => {
    if (Array.isArray(value)) return value[Number(key)] ?? null;
    return isRecord(value) && Object.hasOwn(value, String(key)) ? value[String(key)] : null;
  };
  const or = (): unknown => {
    let value = and();
    while (peek() === '||') {
      next();
      const right = and();
      value = truthy(value) ? value : right;
    }
    return value;
  };
  const and = (): unknown => {
    let value = equality();
    while (peek() === '&&') {
      next();
      const right = equality();
      value = truthy(value) ? right : value;
    }
    return value;
  };
  const equality = (): unknown => {
    let value = unary();
    while (peek() === '==' || peek() === '!=') {
      const wanted = next() === '==';
      value = looseEqual(value, unary()) === wanted;
    }
    return value;
  };
  const unary = (): unknown => {
    if (peek() !== '!') return postfix();
    next();
    return !truthy(unary());
  };
  const postfix = (): unknown => {
    let value = primary();
    while (peek() === '.' || peek() === '[') {
      if (next() === '.') value = member(value, next());
      else {
        const key = or();
        take(']');
        value = member(value, key);
      }
    }
    return value;
  };
  const primary = (): unknown => {
    const token = next();
    if (token === '(') {
      const value = or();
      take(')');
      return value;
    }
    if (token.startsWith("'")) return token.slice(1, -1).replaceAll("''", "'");
    if (/^\d+$/.test(token)) return Number(token);
    if (token === 'true' || token === 'false') return token === 'true';
    if (token === 'null') return null;
    if (peek() !== '(') return context[token] ?? null;
    next();
    const args: unknown[] = [];
    while (peek() !== ')') {
      args.push(or());
      if (peek() === ',') next();
    }
    next();
    if (token === 'fromJSON') return JSON.parse(expressionText(args[0])) as unknown;
    if (token === 'format') return expressionText(args[0]).replace(/\{(\d+)\}/g, (_, index) => expressionText(args[Number(index) + 1]));
    throw new Error(`function ${token} is not modelled: ${expression}`);
  };
  const value = or();
  if (at !== tokens.length) throw new Error(`cannot read: ${expression}`);
  return value;
}

function interpolate(template: string, context: Record<string, unknown>): string {
  return template.replace(/\$\{\{(.*?)\}\}/g, (_, expression: string) => expressionText(evaluate(expression, context)));
}

/** The outputs release-please-action sets for the released `paths` (its `outputReleases`). */
function releaseOutputs(paths: string[], sha = RELEASED_SHA, version = '9.8.7'): Record<string, string> {
  const outputs: Record<string, string> = { releases_created: String(paths.length > 0), paths_released: JSON.stringify(paths) };
  for (const released of paths) {
    outputs[`${released}--release_created`] = 'true';
    outputs[`${released}--sha`] = sha;
    outputs[`${released}--version`] = version;
  }
  return outputs;
}

interface ReleaseContext extends Record<string, unknown> {
  github: { event_name: string; token: string; repository: string; event: Record<string, unknown> };
  inputs: Record<string, string>;
  needs: { 'release-please': { outputs: Record<string, string> } };
}

/**
 * The expression context of the jobs after `release-please`. `released` holds the outputs of the
 * release step, and is absent when that step is skipped. The job outputs are the real expressions.
 */
function releaseContext(scenario: { inputs?: Record<string, string>; released?: Record<string, string> }): ReleaseContext {
  const manual = scenario.inputs !== undefined;
  const github = {
    event_name: manual ? 'workflow_dispatch' : 'workflow_run',
    token: JOB_TOKEN,
    repository: REPOSITORY,
    event: manual ? {} : { workflow_run: { head_sha: TRIGGER_SHA, conclusion: 'success', event: 'push' } },
  };
  const inputs = scenario.inputs ?? {};
  const secrets = { GITHUB_TOKEN: JOB_TOKEN, OVSX_TOKEN: 'ovsx-token', VSCE_TOKEN: 'vsce-token' };
  const rawJobs = rawWorkflow(RELEASE_WORKFLOW).jobs;
  const releaseJob = isRecord(rawJobs) && isRecord(rawJobs['release-please']) ? rawJobs['release-please'] : {};
  const stepContext = { github, inputs, steps: { release: { outputs: scenario.released ?? {} } } };
  const outputs = Object.fromEntries(
    Object.entries(stringMap(releaseJob.outputs)).map(([name, value]) => [name, interpolate(value, stepContext)]),
  );
  return { github, inputs, secrets, needs: { 'release-please': { outputs } } };
}

/** The jobs of release.yml that run: every needed job ran, and `if` holds. */
function releaseJobsThatRun(context: ReleaseContext): string[] {
  const ran: string[] = [];
  for (const [name, job] of Object.entries(loadJobs(RELEASE_WORKFLOW))) {
    if (!job.needs.every((needed) => ran.includes(needed))) continue;
    if (job.if === undefined || truthy(evaluate(job.if, context))) ran.push(name);
  }
  return ran;
}

/** What a job checks out, stamps and names, with the expressions evaluated. */
function sourceRevisions(job: Job, context: ReleaseContext): string[] {
  return job.steps.flatMap((step) => {
    const found: string[] = [];
    if (step.uses?.startsWith('actions/checkout@')) found.push(`ref ${interpolate(String(step.with.ref ?? ''), context)}`);
    if (step.env.SOURCE_SHA !== undefined) found.push(`SOURCE_SHA ${interpolate(step.env.SOURCE_SHA, context)}`);
    if (/^actions\/(upload|download)-artifact@/.test(step.uses ?? '')) {
      found.push(`artifact ${interpolate(String(step.with.name), context)}`);
    }
    return found;
  });
}

interface Sandbox {
  dir: string;
  /** Put a shell script on PATH under `name`. */
  stub(name: string, body: string): void;
  /** The lines the stubs appended to `$STUB_LOG`. */
  log(): string[];
  /**
   * Run the `run:` steps as the runner does: `bash -e`, the `if`, `env` and `working-directory` of each
   * step, the outputs of a step passed to the next ones. The first failure ends the job.
   */
  run(steps: Step[], context: ReleaseContext): { status: number | null; stdout: string; steps: Record<string, unknown> };
}

function withSandbox<T>(use: (sandbox: Sandbox) => T): T {
  const base = mkdtempSync(path.join(tmpdir(), 'release-steps-'));
  try {
    const dir = path.join(base, 'work');
    const bin = path.join(base, 'bin');
    const logFile = path.join(base, 'stub.log');
    mkdirSync(dir);
    mkdirSync(bin);
    let count = 0;
    return use({
      dir,
      stub(name, body) {
        writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}\n`);
        chmodSync(path.join(bin, name), 0o755);
      },
      log: () => (existsSync(logFile) ? readFileSync(logFile, 'utf8').split('\n').filter((line) => line !== '') : []),
      run(steps, context) {
        const outputs: Record<string, unknown> = {};
        let stdout = '';
        for (const step of steps) {
          if (step.run === undefined) continue;
          const stepContext = { ...context, steps: outputs };
          if (step.if !== undefined && !truthy(evaluate(step.if, stepContext))) continue;
          const outputFile = path.join(base, `output-${(count += 1)}`);
          writeFileSync(outputFile, '');
          const env: Record<string, string> = {
            PATH: `${bin}:${process.env.PATH ?? ''}`,
            HOME: process.env.HOME ?? '',
            STUB_LOG: logFile,
            GITHUB_OUTPUT: outputFile,
            GITHUB_REPOSITORY: context.github.repository,
            GITHUB_EVENT_NAME: context.github.event_name,
          };
          for (const [key, value] of Object.entries(step.env)) env[key] = interpolate(value, stepContext);
          const ran = spawnSync('bash', ['-e', '-c', interpolate(step.run, stepContext)], {
            cwd: path.join(dir, step.workingDirectory ?? '.'),
            encoding: 'utf8',
            env,
          });
          stdout += ran.stdout;
          if (ran.status !== 0) return { status: ran.status, stdout, steps: outputs };
          if (step.id !== undefined) {
            const written = readFileSync(outputFile, 'utf8').split('\n').filter((line) => line.includes('='));
            outputs[step.id] = {
              outputs: Object.fromEntries(written.map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)])),
            };
          }
        }
        return { status: 0, stdout, steps: outputs };
      },
    });
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}

/** The steps of verify that run before the sources are checked out. */
function stepsBeforeCheckout(): Step[] {
  const steps = loadJobs(RELEASE_WORKFLOW).verify!.steps;
  return steps.slice(0, steps.findIndex((step) => step.uses === CHECKOUT));
}

/** Run publish-vscode on a checkout whose extension has `version`, with a stale VSIX beside it. */
function publishVscode(context: ReleaseContext, version: string): { status: number | null; stdout: string; log: string[] } {
  return withSandbox((sandbox) => {
    const extension = path.join(sandbox.dir, 'packages/vscode-extension');
    mkdirSync(extension, { recursive: true });
    writeFileSync(path.join(extension, 'package.json'), JSON.stringify({ name: 'neosyringe-vscode', version }));
    writeFileSync(path.join(extension, 'esbuild.mjs'), '');
    writeFileSync(path.join(extension, 'neosyringe-vscode-0.0.1.vsix'), '');
    for (const name of ['gh', 'pnpm']) sandbox.stub(name, `echo "${name} $*" >> "$STUB_LOG"`);
    const result = sandbox.run(loadJobs(RELEASE_WORKFLOW)['publish-vscode']!.steps, context);
    return { status: result.status, stdout: result.stdout, log: sandbox.log() };
  });
}

/** The three uploads of a version, as the stubs of `gh` and `pnpm` receive them. */
function uploadsOf(version: string): string[] {
  const vsix = `neosyringe-vscode-${version}.vsix`;
  return [
    `gh release upload neosyringe-vscode-v${version} ${vsix} --clobber`,
    `pnpm exec ovsx publish ${vsix} -p ovsx-token`,
    `pnpm exec vsce publish --packagePath ${vsix} -p vsce-token`,
  ];
}

const UPLOAD = /release upload|ovsx publish|vsce publish/;

describe('RELEASE-SHA release workflow', () => {
  it('RELEASE-SHA a raced run checks out, stamps and names the released commit', () => {
    const context = releaseContext({ released: releaseOutputs(['packages/core', 'packages/vscode-extension']) });
    const jobs = loadJobs(RELEASE_WORKFLOW);
    const found = Object.fromEntries(['verify', 'publish', 'publish-vscode'].map((name) => [name, sourceRevisions(jobs[name]!, context)]));
    expect(found).toEqual({
      verify: [
        `ref ${RELEASED_SHA}`,
        `SOURCE_SHA ${RELEASED_SHA}`,
        `artifact qualified-release-${RELEASED_SHA}`,
        `artifact failed-qualification-${RELEASED_SHA}`,
      ],
      publish: [`ref ${RELEASED_SHA}`, `artifact qualified-release-${RELEASED_SHA}`, `SOURCE_SHA ${RELEASED_SHA}`],
      'publish-vscode': [`ref ${RELEASED_SHA}`],
    });
  });

  it('RELEASE-SHA release_sha from any released path, empty when none', () => {
    const releaseSha = (released?: Record<string, string>): string | undefined =>
      releaseContext({ released }).needs['release-please'].outputs.release_sha;
    expect(releaseSha(releaseOutputs(['packages/core', 'packages/vscode-extension']))).toBe(RELEASED_SHA);
    expect(releaseSha(releaseOutputs(['packages/unplugin']))).toBe(RELEASED_SHA);
    expect(releaseSha(releaseOutputs([]))).toBe('');
    expect(releaseSha(undefined)).toBe('');
  });

  it('RELEASE-SHA an empty released sha fails before checkout', () => {
    const run = (context: ReleaseContext) => withSandbox((sandbox) => sandbox.run(stepsBeforeCheckout(), context));
    const empty = run(releaseContext({ released: releaseOutputs([]) }));
    expect(empty.status).toBe(1);
    expect(empty.stdout).toContain('::error::');
    expect(run(releaseContext({ inputs: { sha: '', target: 'npm' } })).status).toBe(1);
    expect(run(releaseContext({ released: releaseOutputs(['packages/core'], TRIGGER_SHA) })).status).toBe(0);
  });

  it('RELEASE-SHA a moved main releases nothing and says so', () => {
    const steps = loadJobs(RELEASE_WORKFLOW)['release-please']!.steps;
    const at = steps.findIndex((step) => step.uses?.startsWith('googleapis/release-please-action@'));
    const releaseStep = steps[at]!;
    /** `answer` is what gh prints for the HEAD of main, `exit` its status. */
    const check = (answer: string, exit = 0, context = releaseContext({})) =>
      withSandbox((sandbox) => {
        sandbox.stub(
          'gh',
          [
            `[ "$GH_TOKEN" = ${JOB_TOKEN} ] || exit 4`,
            `[ "$*" = "api repos/${REPOSITORY}/git/ref/heads/main --jq .object.sha" ] || exit 1`,
            `printf '%s' '${answer}'`,
            `exit ${exit}`,
          ].join('\n'),
        );
        const result = sandbox.run(steps.slice(0, at), context);
        const releases = truthy(evaluate(releaseStep.if ?? 'true', { ...context, steps: result.steps }));
        return { status: result.status, stdout: result.stdout, releases: result.status === 0 && releases };
      });

    const moved = check('c'.repeat(40));
    expect(moved.releases).toBe(false);
    expect(moved.status).toBe(0);
    expect(moved.stdout).toContain('::notice::');

    const unmoved = check(TRIGGER_SHA);
    expect(unmoved).toMatchObject({ status: 0, releases: true });
    expect(unmoved.stdout).not.toContain('::notice::');

    expect(check('{"message":"Not Found"}', 1).status).not.toBe(0);
    expect(check('').status).not.toBe(0);

    const manual = check('', 1, releaseContext({ inputs: { sha: RELEASED_SHA, target: 'npm' } }));
    expect(manual).toMatchObject({ status: 0, releases: false });
  });

  it('RELEASE-SHA a released commit R older than the triggering H needs a successful CI of R', () => {
    /** `runs` is the number of successful push runs of ci.yml for R, or null when gh fails. */
    const verify = (runs: number | null, context = releaseContext({ released: releaseOutputs(['packages/core']) })) =>
      withSandbox((sandbox) => {
        sandbox.stub(
          'gh',
          [
            'echo "$*" >> "$STUB_LOG"',
            `[ "$GH_TOKEN" = ${JOB_TOKEN} ] || exit 4`,
            `case "$1 $2" in "api repos/${REPOSITORY}/actions/workflows/ci.yml/runs?"*) ;; *) exit 1 ;; esac`,
            `for part in head_sha=${RELEASED_SHA} event=push status=success; do`,
            '  case "$2&" in *"?$part&"* | *"&$part&"*) ;; *) exit 1 ;; esac',
            'done',
            '[ "$3 $4" = "--jq .total_count" ] || exit 1',
            runs === null ? 'exit 1' : `echo ${runs}`,
          ].join('\n'),
        );
        const result = sandbox.run(stepsBeforeCheckout(), context);
        return { status: result.status, calls: sandbox.log().length };
      });

    expect(verify(0).status).toBe(1);
    expect(verify(1)).toEqual({ status: 0, calls: 1 });
    expect(verify(null).status).not.toBe(0);
    const equal = releaseContext({ released: releaseOutputs(['packages/core'], TRIGGER_SHA) });
    expect(verify(null, equal)).toEqual({ status: 0, calls: 0 });
    expect(verify(null, releaseContext({ inputs: { sha: RELEASED_SHA, target: 'npm' } }))).toEqual({ status: 0, calls: 0 });
    expect(loadJobs(RELEASE_WORKFLOW).verify!.permissions).toEqual({ actions: 'read', contents: 'read' });
  });

  it('RELEASE-SHA the dispatch target selects npm or the extension', () => {
    const dispatch = workflowOn(RELEASE_WORKFLOW).workflow_dispatch;
    const declared = isRecord(dispatch) && isRecord(dispatch.inputs) && isRecord(dispatch.inputs.target) ? dispatch.inputs.target : {};
    expect({ type: declared.type, default: declared.default, options: declared.options }).toEqual({
      type: 'choice',
      default: 'npm',
      options: ['npm', 'vscode'],
    });

    const npm = releaseContext({ inputs: { sha: RELEASED_SHA, target: 'npm' } });
    expect(releaseJobsThatRun(npm)).toEqual(['release-please', 'verify', 'publish']);
    const vscode = releaseContext({ inputs: { sha: RELEASED_SHA, target: 'vscode' } });
    expect(releaseJobsThatRun(vscode)).toEqual(['release-please', 'verify', 'publish-vscode']);
    const jobs = loadJobs(RELEASE_WORKFLOW);
    for (const name of ['verify', 'publish-vscode']) {
      expect(sourceRevisions(jobs[name]!, vscode)[0], name).toBe(`ref ${RELEASED_SHA}`);
    }

    const automatic = (paths: string[]): string[] => releaseJobsThatRun(releaseContext({ released: releaseOutputs(paths) }));
    expect(automatic(['packages/core', 'packages/vscode-extension'])).toEqual(['release-please', 'verify', 'publish', 'publish-vscode']);
    expect(automatic(['packages/core'])).toEqual(['release-please', 'verify', 'publish']);
    expect(automatic([])).toEqual(['release-please']);
  });

  it('RELEASE-SHA the tag and VSIX name come from package.json', () => {
    const manual = releaseContext({ inputs: { sha: RELEASED_SHA, target: 'vscode' } });
    const automatic = releaseContext({ released: releaseOutputs(['packages/vscode-extension'], RELEASED_SHA, '9.8.7') });
    for (const context of [manual, automatic]) {
      const result = publishVscode(context, '9.8.7');
      expect(result.log.filter((line) => UPLOAD.test(line))).toEqual(uploadsOf('9.8.7'));
      expect(result.status).toBe(0);
    }
    for (const command of runs(loadJobs(RELEASE_WORKFLOW)['publish-vscode']!)) expect(command).not.toContain('scripts/');
  });

  it('RELEASE-SHA a version mismatch fails before any upload', () => {
    const automatic = releaseContext({ released: releaseOutputs(['packages/vscode-extension'], RELEASED_SHA, '9.8.8') });
    const mismatch = publishVscode(automatic, '9.8.7');
    expect(mismatch.log.filter((line) => UPLOAD.test(line))).toEqual([]);
    expect(mismatch.status).toBe(1);
    expect(mismatch.stdout).toContain('::error::');

    const manual = publishVscode(releaseContext({ inputs: { sha: RELEASED_SHA, target: 'vscode' } }), '9.8.7');
    expect(manual.status).toBe(0);
    expect(manual.log.filter((line) => UPLOAD.test(line))).toHaveLength(3);
  });

  it('RELEASE-SHA the docs state the new behaviour with true citations', () => {
    const release = readFileSync(path.join(root, 'RELEASE.md'), 'utf8');
    const section = (title: string): string[] => {
      const start = release.indexOf(`\n## ${title}`);
      const end = release.indexOf('\n## ', start + 1);
      return start < 0 ? [] : release.slice(start, end < 0 ? undefined : end).split('\n');
    };
    const statements: Array<[string, string[]]> = [
      ['3.', ['HEAD de `main`', '`::notice::`', 'ne publie rien']],
      ['3.', ['`target`', '`npm`', '`vscode`']],
      ['4.', ['`release_sha`', 'checkout', '`SOURCE_SHA`', 'artefacts']],
      ['4.', ['plus ancien', '`ci.yml`', 'succès', 'push']],
      ['Échec de publication', ['CI', 'vert', 'relancez les jobs en échec']],
      ['Échec de publication', ['`target: vscode`', 'depuis `main`', '`sha`']],
    ];
    for (const [title, words] of statements) {
      expect(section(title).some((line) => words.every((word) => line.includes(word))), `${title} ${words.join(' | ')}`).toBe(true);
    }

    // A citation is true when its first and its last line are the ones the page talks about. A third
    // text must be inside the range, where the last line alone does not say where the range stops.
    type Cited = [first: string, last: string, inside?: string];
    const qualifyStep: [string, string] = ['- name: Qualify exact archives', '--profile release --run'];
    const profileLine: [string, string] = ['--profile release --run', '--profile release --run'];
    const one = (part: string): [string, string] => [part, part];
    const documents: Record<string, Cited[]> = {
      'RELEASE.md': [
        ['workflow_run:', 'branches: [main]'],
        ['workflow_dispatch:', 'default: npm'],
        one("if: github.event_name == 'workflow_dispatch' || (github.event.workflow_run.conclusion"),
        ['- name: Check that main has not moved', 'fi', '::notice::main moved'],
        ['- uses: googleapis/release-please-action@', 'include-component-in-tag'],
        one('include-component-in-tag'),
        one('releases_created: ${{ steps.release'),
        one('release_sha: ${{ steps.release'),
        ['needs: [release-please]', "releases_created == 'true'"],
        ['- name: Require a released commit', 'fi'],
        ['- name: Require a successful CI of the released commit', 'fi'],
        one('ref: ${{ inputs.sha || needs.release-please.outputs.release_sha }}'),
        ['- name: Upload qualified release', 'retention-days: 30'],
        ['needs: [release-please, verify]', "releases_created == 'true'"],
        ['- name: Download qualified release', 'NODE_AUTH_TOKEN:'],
        ['needs: [release-please, verify]', "vscode_released == 'true'"],
        ['- name: Read the extension version', 'pnpm exec vsce publish'],
        one('continue-on-error: true'),
        one('secrets.RELEASE_PLEASE_TOKEN'),
        one('secrets.NPM_TOKEN'),
        one('secrets.OVSX_TOKEN'),
        one('secrets.VSCE_TOKEN'),
        one('--tag next'),
        one('name: qualified-release-'),
        one('retention-days: 30'),
      ],
      'contributing/release/compatibility.md': [qualifyStep],
      'contributing/benchmarks/G15-light-loading.md': [qualifyStep],
      'contributing/release/exact-archives.md': [profileLine],
      'contributing/release/qualification.md': [profileLine],
    };
    for (const [file, expected] of Object.entries(documents)) {
      const cites = releaseCitations(readFileSync(path.join(root, file), 'utf8'));
      const holds = (cite: Citation, [first, last, inside = '']: Cited): boolean => {
        const lines = cite.text.split('\n');
        return lines[0]!.includes(first) && lines.at(-1)!.includes(last) && cite.text.includes(inside);
      };
      for (const wanted of expected) expect(cites.some((cite) => holds(cite, wanted)), `${file}: no citation of ${wanted[0]}`).toBe(true);
      for (const cite of cites) expect(expected.some((wanted) => holds(cite, wanted)), `${file}: release.yml:${cite.from}-${cite.to}`).toBe(true);
    }
  });
});

describe('CI core shards and TypeScript 6 jobs', () => {
  const ci = '.github/workflows/ci.yml';

  it('test-core runs each shard of each Node version once', () => {
    const raw = rawWorkflow(ci).jobs as Record<string, { strategy?: { matrix?: Record<string, unknown>; 'fail-fast'?: unknown } }>;
    const strategy = raw['test-core']?.strategy;
    expect(strategy?.['fail-fast']).toBe(false);
    // An `include` list and no other axis: no leg is multiplied.
    expect(Object.keys(strategy?.matrix ?? {})).toEqual(['include']);
    expect(coreLegs()).toEqual(CORE_LEGS);

    const job = loadJobs(ci)['test-core']!;
    // One name per leg, so that a red shard can be told from the others.
    expect(job.name).toBe('Test core (Node ${{ matrix.node-version }}, ${{ matrix.shard }}/${{ matrix.shards }})');
    // The two test steps have opposite conditions: each leg runs exactly one, after the build, with its own shard.
    expect(job.steps.filter((step) => step.run !== undefined).map((step) => [step.run, step.if])).toEqual([
      ['pnpm build', undefined],
      [CORE_SHARD_COVERAGE, 'matrix.node-version == 22'],
      [CORE_SHARD, 'matrix.node-version != 22'],
    ]);
  });

  it('only Node 22 shards cover, upload distinct blobs', () => {
    const job = loadJobs(ci)['test-core']!;
    const covering = job.steps.filter((step) => step.run?.includes('--coverage'));
    expect(covering.map((step) => [step.run, step.if])).toEqual([[CORE_SHARD_COVERAGE, 'matrix.node-version == 22']]);

    const steps = rawSteps('test-core');
    const uploads = steps.filter((step) => String(step.uses).startsWith('actions/upload-artifact@'));
    expect(uploads).toHaveLength(1);
    expect(uploads[0]?.uses).toBe(UPLOAD_ARTIFACT);
    expect(uploads[0]?.if).toBe('matrix.node-version == 22');
    expect(uploads[0]?.with).toEqual({
      name: 'core-blob-${{ matrix.shard }}',
      path: BLOB_FOLDER,
      'if-no-files-found': 'error',
      overwrite: true,
      'include-hidden-files': true,
    });
    expect(steps.indexOf(uploads[0]!)).toBeGreaterThan(steps.findIndex((step) => step.run === CORE_SHARD_COVERAGE));

    const config = readFileSync(path.join(root, 'packages/core/vitest.config.ts'), 'utf8');
    const block = /thresholds:\s*\{([^}]*)\}/.exec(config)?.[1] ?? '';
    const thresholds = Object.fromEntries([...block.matchAll(/(\w+):\s*(\d+)/g)].map((found) => [found[1], Number(found[2])]));
    expect(thresholds).toEqual({ statements: 88, branches: 82, functions: 91, lines: 91 });
  });

  it('the merge job merges all blobs, then Codecov', () => {
    const jobs = loadJobs(ci);
    const job = jobs['test-core-coverage'];
    expect(job, 'ci.yml has no job test-core-coverage').toBeDefined();
    expect(job?.name).toBe('Core coverage (Node 22)');
    expect(job?.runsOn).toBe('ubuntu-latest');
    expect(job?.needs).toEqual(['test-core']);
    // No condition: a red shard leaves the job skipped, and `Required checks` refuses a skipped job.
    expect(job?.if).toBeUndefined();
    expect(job?.continueOnError).toBe(false);
    expect(job?.steps.filter((step) => step.if !== undefined || step.continueOnError)).toEqual([]);
    const count = job?.steps.find((step) => step.name === 'Count the coverage blobs')?.run;
    expect(job?.steps.map((step) => step.uses ?? step.run)).toEqual([CHECKOUT, SETUP, 'pnpm build', DOWNLOAD_ARTIFACT, count, CORE_MERGE, CODECOV]);
    expect(job?.steps.find((step) => step.uses === SETUP)?.with['node-version']).toBe(22);
    expect(rawSteps('test-core-coverage').find((step) => step.uses === DOWNLOAD_ARTIFACT)?.with).toEqual({
      pattern: 'core-blob-*',
      // Without it each artifact lands in its own folder, which `--merge-reports` refuses.
      'merge-multiple': true,
      path: BLOB_FOLDER,
    });
    expect(count).toContain(BLOB_FOLDER);
    // The thresholds of the config apply to the merge: only the shard command overrides them.
    const overriding = Object.entries(jobs).flatMap(([key, item]) => runs(item).filter((run) => run.includes('coverage.thresholds')).map(() => key));
    expect(overriding).toEqual(['test-core', 'test-plugin']);
  });

  it('the merge job refuses any blob count but 4', () => {
    const count = loadJobs(ci)['test-core-coverage']?.steps.find((step) => step.name === 'Count the coverage blobs')?.run;
    expect(count, 'ci.yml has no count step').toBeDefined();
    const directory = mkdtempSync(path.join(tmpdir(), 'core-blob-count-'));
    try {
      const run = () => spawnSync('bash', ['-e', '-c', count ?? ''], { cwd: directory, encoding: 'utf8' }).status;
      expect(run(), 'no folder').not.toBe(0);
      const folder = path.join(directory, BLOB_FOLDER);
      mkdirSync(folder, { recursive: true });
      for (const blobs of [0, 1, 2, 3, 4, 5]) {
        if (blobs > 0) writeFileSync(path.join(folder, `blob-${blobs}-4.json`), '[]');
        if (blobs === 4) expect(run(), `${blobs} blobs`).toBe(0);
        else expect(run(), `${blobs} blobs`).not.toBe(0);
      }
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('the merge command fails under a threshold and passes above it', { timeout: 60_000 }, () => {
    const jobs = loadJobs(ci);
    const merge = runs(jobs['test-core-coverage'] ?? asJob({})).find((run) => run.includes('--merge-reports'));
    expect(merge, 'ci.yml has no merge command').toBeDefined();
    const shard = runs(jobs['test-core']!).find((run) => run.includes('--coverage')) ?? '';
    // The vitest arguments of the two commands of ci.yml, on a fixture of two shards.
    const mergeArgs = (merge ?? '').split(' exec vitest ')[1]!.split(' ');
    const shardArgs = (index: number) =>
      ['run', ...shard.replace('${{ matrix.shard }}/${{ matrix.shards }}', `${index}/2`).split(' run test ')[1]!.split(' ')];
    const directory = mkdtempSync(path.join(tmpdir(), 'core-blob-merge-'));
    try {
      symlinkSync(path.join(root, 'node_modules'), path.join(directory, 'node_modules'), 'dir');
      mkdirSync(path.join(directory, 'src'));
      writeFileSync(path.join(directory, 'src/pick.mjs'), 'export function first() { return 1; }\nexport function second() { return 2; }\nexport function never() { return 3; }\n');
      for (const name of ['first', 'second']) {
        writeFileSync(path.join(directory, `${name}.test.mjs`), `import { ${name} } from './src/pick.mjs';\ntest('${name}', () => { expect(${name}()).toBeGreaterThan(0); });\n`);
      }
      const configure = (functions: number) =>
        writeFileSync(
          path.join(directory, 'vitest.config.mjs'),
          `export default { cacheDir: '.cache', test: { globals: true, coverage: { provider: 'v8', include: ['src/**'], thresholds: { functions: ${functions} } } } };\n`,
        );
      // A vitest started by a vitest: the variables of the outer run are not for the inner one.
      const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('VITEST')));
      const vitest = (args: string[]) => {
        const ran = spawnSync(process.execPath, [path.join(root, 'node_modules/vitest/vitest.mjs'), ...args], { cwd: directory, encoding: 'utf8', env });
        return { status: ran.status, output: `${ran.stdout}${ran.stderr}` };
      };

      // Each shard covers one function of three: it misses the threshold and still passes, with the flags of ci.yml.
      configure(60);
      for (const index of [1, 2]) {
        const ran = vitest(shardArgs(index));
        expect(ran.status, ran.output).toBe(0);
      }
      expect(readdirSync(path.join(directory, '.vitest-reports')).sort()).toEqual(['blob-1-2.json', 'blob-2-2.json']);

      // Both blobs together cover two functions of three.
      configure(90);
      const under = vitest(mergeArgs);
      expect(under.status, under.output).toBe(1);
      expect(under.output).toContain('does not meet global threshold');
      configure(60);
      const above = vitest(mergeArgs);
      expect(above.status, above.output).toBe(0);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('TypeScript 6 test and e2e are two jobs', () => {
    const jobs = loadJobs(ci);
    const e2e = jobs['typescript-6-e2e'];
    expect(e2e, 'ci.yml has no job typescript-6-e2e').toBeDefined();
    expect(e2e?.name).toBe('TypeScript 6 e2e (Node 22, ${{ matrix.shard }}/2)');
    const unit = jobs['typescript-6']!;
    expect(unit.name).toBe('TypeScript 6 (Node 22)');
    for (const job of [unit, e2e!]) {
      expect(job.runsOn).toBe('ubuntu-latest');
      expect(job.needs).toEqual([]);
      expect(job.if).toBeUndefined();
      expect(job.continueOnError).toBe(false);
      expect(job.steps.filter((step) => step.if !== undefined || step.continueOnError)).toEqual([]);
      expect(job.steps[0]?.uses).toBe(CHECKOUT);
      expect(job.steps.find((step) => step.uses === SETUP)?.with['node-version']).toBe(22);
    }
    expect(runs(e2e!)).toEqual([USE_TYPESCRIPT_6, 'pnpm build', E2E_SHARD]);
    expect(runs(unit)).toEqual([
      USE_TYPESCRIPT_6,
      'pnpm build',
      'pnpm --filter @djodjonx/neosyringe-core exec vitest run tests/compiler',
      'test "$(node -p "require(\'typescript\').version")" = 6.0.3 && node scripts/ci/consumer-types-scale.mjs 10000 --distinct',
      'pnpm typecheck',
      TS6_REST_TEST,
    ]);
  });

  it('required fails on either new job', () => {
    const needs = loadJobs(ci).required?.needs ?? [];
    expect(needs).toEqual(expect.arrayContaining(['test-core-coverage', 'typescript-6-e2e']));
    expect(needs.at(-1)).toBe('docs');
    const run = (override: Record<string, string>) =>
      spawnSync(process.execPath, ['scripts/ci/required-results.mjs'], {
        cwd: root,
        encoding: 'utf8',
        env: { ...process.env, JOB_RESULTS: JSON.stringify(Object.fromEntries(needs.map((key) => [key, { result: override[key] ?? 'success' }]))) },
      });
    expect(run({}).status).toBe(0);
    for (const key of ['test-core-coverage', 'typescript-6-e2e']) {
      for (const result of ['failure', 'cancelled', 'skipped']) {
        const ran = run({ [key]: result });
        expect(ran.status, `${key} ${result}`).toBe(1);
        expect(ran.stderr, `${key} ${result}`).toContain(`${key}=${result}`);
      }
    }
  });

  it('the pages name the new jobs', () => {
    const compatibility = 'contributing/release/compatibility.md';
    const tested = pageLine(compatibility, '- Node 22, Node 24 and Node 26 on `ubuntu-latest`');
    expect(tested).toContain('`test-core-coverage`');
    expect(tested).not.toContain('with the same matrix');

    const typescript = pageLine(compatibility, '- TypeScript 5.9.3, 6.0.3 and 7.1.2.');
    for (const key of ['typescript-6', 'typescript-6-e2e']) {
      expect(typescript).toContain(`\`${key}\``);
      expect(typescript).toContain(`\`.github/workflows/ci.yml:${jobLines(key)}\``);
    }
    expect(typescript).not.toContain('`pnpm test` and `pnpm test:e2e`');

    expect(pageLine(compatibility, '- What CI runs.')).toContain('`test-core-coverage`');
    expect(pageLine(compatibility, '- What the runtime needs. `await using` itself')).toContain(
      `\`.github/workflows/ci.yml:${ciLine('test-core', 'matrix:')}-${ciLine('test-core', '- { node-version: 26, shard: 2, shards: 2 }')}\``,
    );
    expect(pageLine('contributing/release/qualification.md', 'The proof `integration-composition` runs')).toContain('`test-core-coverage`');
    const ledger = JSON.parse(readFileSync(path.join(root, 'contributing/release/qualification-ledger.json'), 'utf8')) as { entries: Array<{ id: string; missing?: string }> };
    expect(ledger.entries.find((entry) => entry.id === 'unit')?.missing).toContain('`test-core-coverage`');
    expect(pageLine('contributing/benchmarks/G15-light-loading.md', 'The cold-import test loads the plugin')).toContain(
      `\`.github/workflows/ci.yml:${ciLine('test-ci', `run: ${TEST_CI_SHARD}`)}\``,
    );
  });
});

describe('official templates', () => {
  it('the official templates job is required', () => {
    const jobs = loadJobs('.github/workflows/ci.yml');
    const job = jobs['official-templates'];
    expect(job, 'ci.yml has no job official-templates').toBeDefined();
    if (!job) return;
    expect(job.name).toBe('Official templates');
    expect(job.timeoutMinutes).toBeDefined();
    expect(job.if).toBeUndefined();
    expect(job.continueOnError).toBe(false);
    expect(job.steps.find((step) => step.uses === SETUP)?.with['node-version']).toBe(22);
    expect(runs(job)).toEqual([
      'pnpm build',
      'pnpm exec playwright install --with-deps chromium',
      'pnpm test:templates',
      'pnpm templates:check pinned',
    ]);
    for (const step of job.steps) {
      expect(step.if, step.run).toBeUndefined();
      expect(step.continueOnError, step.run).toBe(false);
    }
    const needs = jobs.required?.needs ?? [];
    expect(needs[needs.indexOf('direct-run') - 1]).toBe('official-templates');
    expect(needs.at(-1)).toBe('docs');
    const order = Object.keys(jobs);
    expect(order[order.indexOf('direct-run') - 1]).toBe('official-templates');
    const manifest = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
    expect(manifest.scripts['templates:check']).toBe('node scripts/ci/official-templates.mjs');
    expect(manifest.scripts['test:templates']).toBe('vitest run tests/templates/checker.test.ts tests/templates/installed.test.ts');
  });

  it('the scheduled templates run blocks nothing', () => {
    const file = '.github/workflows/official-templates.yml';
    const on = workflowOn(file);
    expect(Object.keys(on).toSorted(), `${file} runs weekly and on demand only`).toEqual(['schedule', 'workflow_dispatch']);
    expect(JSON.stringify(on.schedule)).toMatch(/"cron":"\S+ \S+ \* \* \d"/);
    const jobs = Object.entries(loadJobs(file));
    expect(jobs).toHaveLength(1);
    for (const [key, job] of jobs) {
      expect(job.continueOnError, key).toBe(false);
      expect(job.if, key).toBeUndefined();
      expect(job.timeoutMinutes, key).toBeDefined();
      expect(runs(job).at(-1)).toBe('pnpm templates:check latest');
      for (const step of job.steps) expect(step.continueOnError || step.if !== undefined, step.run).toBe(false);
      expect(loadJobs('.github/workflows/ci.yml').required?.needs).not.toContain(key);
    }
  });
});

const SPLIT_CI = '.github/workflows/ci.yml';
const SPLIT_CORE = '@djodjonx/neosyringe-core';
const SPLIT_PLUGIN = '@djodjonx/neosyringe-plugin';
/** A shard of a matrix of two, as the jobs with no Node axis write it. */
const HALF = '--shard=${{ matrix.shard }}/2';
const PLUGIN_TEST = `pnpm --filter ${SPLIT_PLUGIN} run test`;
const PLUGIN_SHARD_COVERAGE = `${PLUGIN_TEST} --shard=\${{ matrix.shard }}/\${{ matrix.shards }} --coverage --reporter=blob --reporter=default ${['statements', 'branches', 'functions', 'lines'].map((metric) => `--coverage.thresholds.${metric}=0`).join(' ')}`;
const PLUGIN_MERGE = `pnpm --filter ${SPLIT_PLUGIN} exec vitest run --merge-reports --coverage`;
const PLUGIN_BLOBS = 'packages/unplugin/.vitest-reports';
const REST_COVERAGE = `pnpm -r --workspace-concurrency=1 --filter "!${SPLIT_CORE}" --filter "!${SPLIT_PLUGIN}" run test --coverage`;
const TS6_REST_TEST = `pnpm -r --filter "!${SPLIT_CORE}" run test`;
const TS_VERSION_ASSERT = 'test "$(node -p "require(\'typescript\').version")" = 6.0.3';
const ALIAS_ASSERT = `test "$(pnpm --filter ${SPLIT_CORE} exec node -p "require('typescript-native/package.json').version")" = 7.1.2`;
const LINK_TS71 = 'for p in core unplugin cli; do ln -sfn "$(realpath packages/core/node_modules/typescript-native)" "packages/$p/node_modules/typescript"; done';
const TS71_E2E = `NEOSYRINGE_EXPECT_BINDING=typescript-native pnpm test:e2e ${HALF}`;
const NEW_JOBS = ['test-plugin', 'test-plugin-coverage', 'typescript-6-core', 'typescript-7-1-e2e', 'windows-plugin'];

type Leg = Record<string, string | number>;

/** The `strategy` of a job of ci.yml, `{}` when it has none. */
function strategyOf(key: string): Record<string, unknown> {
  const jobs = rawWorkflow(SPLIT_CI).jobs;
  const job = isRecord(jobs) ? jobs[key] : undefined;
  return isRecord(job) && isRecord(job.strategy) ? job.strategy : {};
}

/** The legs GitHub starts for a job: its `include` list, or the product of its axes. A job with no matrix has one leg. */
function legsOf(key: string): Leg[] {
  const matrix = strategyOf(key).matrix;
  if (!isRecord(matrix)) return [{}];
  const axes = Object.entries(matrix).filter(([name]) => name !== 'include' && name !== 'exclude');
  const include = (Array.isArray(matrix.include) ? matrix.include.filter(isRecord) : []) as Leg[];
  if (matrix.exclude !== undefined || (axes.length > 0 && include.length > 0)) throw new Error(`${key}: matrix not modelled`);
  if (axes.length === 0) return include;
  return axes.reduce<Leg[]>((legs, [name, values]) => legs.flatMap((leg) => (values as Array<string | number>).map((value) => ({ ...leg, [name]: value }))), [{}]);
}

/** What one leg of a job runs when no step fails: its Node version and the steps whose condition holds, matrix values written in. */
function legRun(job: Job, leg: Leg): { node: string; steps: Step[]; runs: string[] } {
  const context = { matrix: leg };
  const matrixOnly = (text: string) => text.replace(/\$\{\{\s*matrix\.([\w-]+)\s*\}\}/g, (_, name: string) => String(leg[name] ?? ''));
  const holds = (condition: string) => truthy(evaluate(condition.replace(/^\$\{\{|\}\}$/g, '').replaceAll('!cancelled()', 'true'), context));
  const steps = job.steps.filter((step) => step.if === undefined || holds(step.if));
  const setup = job.steps.find((step) => step.uses === SETUP);
  return {
    node: matrixOnly(String(setup?.with['node-version'] ?? '')),
    steps,
    runs: steps.flatMap((step) => (step.run === undefined ? [] : [matrixOnly(step.run)])),
  };
}

/** The exit status of the blob count step of a merge job, on a folder of `blobs` files. */
function blobCountStatus(command: string, folder: string, blobs: number): number | null {
  const directory = mkdtempSync(path.join(tmpdir(), 'blob-count-'));
  try {
    mkdirSync(path.join(directory, folder), { recursive: true });
    for (let at = 1; at <= blobs; at++) writeFileSync(path.join(directory, folder, `blob-${at}.json`), '[]');
    return spawnSync('bash', ['-e', '-c', command], { cwd: directory, encoding: 'utf8' }).status;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function blobCountCommand(jobs: Record<string, Job>, key: string): string {
  return jobs[key]?.steps.find((step) => step.name === 'Count the coverage blobs')?.run ?? 'exit 99';
}

/** The names of the workspace packages that have a `test` script, from the globs of pnpm-workspace.yaml. */
function testedPackages(): string[] {
  const workspace = parse(readFileSync(path.join(root, 'pnpm-workspace.yaml'), 'utf8')) as { packages: string[] };
  return workspace.packages.flatMap((glob) => {
    const parent = glob.replace(/\/\*$/, '');
    return readdirSync(path.join(root, parent)).flatMap((dir) => {
      const manifest = path.join(root, parent, dir, 'package.json');
      if (!existsSync(manifest)) return [];
      const json = JSON.parse(readFileSync(manifest, 'utf8')) as { name: string; scripts?: { test?: string } };
      return json.scripts?.test === undefined ? [] : [json.name];
    });
  });
}

/** The first line of the job `key` that starts with `start` once trimmed, as cited; `0` when there is none. */
function ciStart(key: string, start: string): string {
  const [from = 0, to = 0] = jobLines(key).split('-').map(Number);
  const lines = readFileSync(path.join(root, SPLIT_CI), 'utf8').split('\n');
  return String(lines.findIndex((line, index) => index + 1 >= from && index + 1 <= to && line.trim().startsWith(start)) + 1);
}

/** `name line of the step first`-`run line of the step last` of a job of ci.yml. */
function ciSteps(key: string, first: string, last: string): string {
  const lines = readFileSync(path.join(root, SPLIT_CI), 'utf8').split('\n');
  const from = ciLine(key, `- name: ${first}`);
  const named = ciLine(key, `- name: ${last}`);
  const to = named === 0 ? 0 : lines.findIndex((line, index) => index >= named && line.trim().startsWith('run:')) + 1;
  return `${from}-${to}`;
}

/** The `ci.yml:N` and `ci.yml:N-M` citations of a text, as `N` or `N-M`, sorted. */
function ciCitations(text: string): string[] {
  return [...text.matchAll(/ci\.yml:(\d+(?:-\d+)?)/g)].map((match) => match[1] ?? '').sort();
}

describe('CI split', () => {
  it('split: plugin legs', () => {
    const jobs = loadJobs(SPLIT_CI);
    const job = jobs['test-plugin'];
    expect(job, 'ci.yml has no job test-plugin').toBeDefined();
    expect(job?.needs).toEqual([]);
    expect(job?.if).toBeUndefined();
    const legs = legsOf('test-plugin').map((leg) => ({ leg, ...legRun(job!, leg) }));
    expect(legs.map(({ node, leg }) => `${node}: ${String(leg.shard)}/${String(leg.shards)}`)).toEqual(['22: 1/3', '22: 2/3', '22: 3/3', '24: 1/1', '26: 1/1']);
    const zero = ['statements', 'branches', 'functions', 'lines'].map((metric) => `--coverage.thresholds.${metric}=0`).join(' ');
    for (const { node, leg, runs: commands } of legs) {
      const expected = node === '22'
        ? `${PLUGIN_TEST} --shard=${String(leg.shard)}/3 --coverage --reporter=blob --reporter=default ${zero}`
        : PLUGIN_TEST;
      expect(commands, `Node ${node}`).toEqual(['pnpm build', expected]);
    }
    const upload = rawSteps('test-plugin').filter((step) => String(step.uses).startsWith('actions/upload-artifact@'));
    expect(upload).toHaveLength(1);
    expect(upload[0]?.uses).toBe(UPLOAD_ARTIFACT);
    expect(upload[0]?.if).toBe('matrix.node-version == 22');
    // `core-blob-*` is what `test-core-coverage` downloads: a plugin blob must not match it.
    expect(upload[0]?.with).toEqual({
      name: 'plugin-blob-${{ matrix.shard }}',
      path: PLUGIN_BLOBS,
      'if-no-files-found': 'error',
      overwrite: true,
      'include-hidden-files': true,
    });
    // Thresholds are off on the two shard commands only.
    const off = Object.entries(jobs).flatMap(([key, item]) => runs(item).filter((run) => run.includes('coverage.thresholds')).map((run) => [key, run]));
    expect(off).toEqual([['test-core', CORE_SHARD_COVERAGE], ['test-plugin', PLUGIN_SHARD_COVERAGE]]);
  });

  it('split: plugin merge', () => {
    const jobs = loadJobs(SPLIT_CI);
    const job = jobs['test-plugin-coverage'];
    expect(job, 'ci.yml has no job test-plugin-coverage').toBeDefined();
    expect(job?.needs).toEqual(['test-plugin']);
    expect(job?.if).toBeUndefined();
    expect(job?.steps.filter((step) => step.if !== undefined || step.continueOnError)).toEqual([]);
    expect(job?.steps.find((step) => step.uses === SETUP)?.with['node-version']).toBe(22);
    const count = blobCountCommand(jobs, 'test-plugin-coverage');
    expect(job?.steps.map((step) => step.uses ?? step.run)).toEqual([CHECKOUT, SETUP, 'pnpm build', DOWNLOAD_ARTIFACT, count, PLUGIN_MERGE, CODECOV]);
    expect(rawSteps('test-plugin-coverage').find((step) => step.uses === DOWNLOAD_ARTIFACT)?.with).toEqual({
      pattern: 'plugin-blob-*',
      'merge-multiple': true,
      path: PLUGIN_BLOBS,
    });
    expect([2, 3, 4].map((blobs) => blobCountStatus(count, PLUGIN_BLOBS, blobs) === 0)).toEqual([false, true, false]);
    const config = readFileSync(path.join(root, 'packages/unplugin/vitest.config.ts'), 'utf8');
    const block = /thresholds:\s*\{([^}]*)\}/.exec(config)?.[1] ?? '';
    const thresholds = Object.fromEntries([...block.matchAll(/(\w+):\s*(\d+)/g)].map((found) => [found[1], Number(found[2])]));
    expect(thresholds).toEqual({ statements: 92, branches: 84, functions: 96, lines: 94 });
  });

  it('split: shards', () => {
    const jobs = loadJobs(SPLIT_CI);
    const found: Record<string, string[]> = {};
    for (const [key, job] of Object.entries(jobs)) {
      for (const leg of legsOf(key)) {
        const ran = legRun(job, leg);
        for (const command of ran.runs) {
          const shard = /--shard=(\S+)/.exec(command)?.[1];
          if (shard !== undefined) (found[`${key} ${ran.node}`] ??= []).push(shard);
        }
      }
    }
    const shards = (total: number) => Array.from({ length: total }, (_, at) => `${at + 1}/${total}`);
    expect(found).toEqual({
      'test-core 22': shards(4),
      'test-core 24': shards(2),
      'test-core 26': shards(2),
      'test-plugin 22': shards(3),
      'e2e 22': shards(2),
      'typescript-6-e2e 22': shards(2),
      'typescript-7-1-e2e 22': shards(2),
      'windows-e2e 22': shards(2),
      'windows-core 22': shards(2),
      'test-ci 22': shards(2),
    });
    const count = blobCountCommand(jobs, 'test-core-coverage');
    expect([3, 4, 5].map((blobs) => blobCountStatus(count, BLOB_FOLDER, blobs) === 0)).toEqual([false, true, false]);
    // The archives are validated by one shard, and still after a red e2e step.
    const windows = jobs['windows-e2e']!;
    const validating = legsOf('windows-e2e').flatMap((leg) => legRun(windows, leg).runs.filter((run) => run === 'node scripts/ci/consumer-dist.mjs'));
    expect(validating).toHaveLength(1);
    expect(windows.steps.find((step) => step.run === 'node scripts/ci/consumer-dist.mjs')?.if).toBe('${{ !cancelled() && matrix.shard == 1 }}');
  });

  it('split: test filters', () => {
    const job = loadJobs(SPLIT_CI).test!;
    expect(job.name).toBe('Test (Node ${{ matrix.node-version }})');
    expect(strategyOf('test')).toEqual({ matrix: { 'node-version': [22, 24, 26] }, 'fail-fast': false });
    expect(job.steps.map((step) => step.name ?? step.uses)).toEqual([
      CHECKOUT, SETUP, 'Build packages', 'Compiler contract', 'Lint and unsafe types', 'Type check', 'Test with coverage', 'Upload coverage to Codecov',
    ]);
    expect(runs(job)).toEqual([
      'pnpm build',
      'pnpm --filter @djodjonx/neosyringe-core exec vitest run tests/compiler',
      'pnpm lint && node scripts/ci/no-unsafe-types.mjs --candidate-sources',
      'pnpm typecheck',
      REST_COVERAGE,
    ]);
  });

  it('split: package map', () => {
    const jobs = loadJobs(SPLIT_CI);
    const names = testedPackages();
    expect(names).toContain(SPLIT_CORE);
    expect(names).toContain(SPLIT_PLUGIN);
    // A whole package suite: `pnpm test`, or a `run test` through a filter.
    const suite = /^pnpm test(?::coverage)?(?=\s|$)|\brun test(?=\s|$)/;
    const found: Record<string, Record<string, string[]>> = {};
    for (const [key, job] of Object.entries(jobs)) {
      for (const leg of legsOf(key)) {
        const ran = legRun(job, leg);
        const six = ran.runs.some((run) => run.includes('typescript: 6.0.3'));
        const where = job.runsOn === 'windows-latest' ? `Windows ${ran.node}` : six ? `TypeScript 6 ${ran.node}` : `Linux ${ran.node}`;
        for (const command of ran.runs.filter((run) => suite.test(run))) {
          const shard = /--shard=(\d+)\/\d+/.exec(command)?.[1];
          for (const name of names.filter((one) => filterSelects(command, one))) {
            ((found[where] ??= {})[name] ??= []).push(shard === undefined ? key : `${key} #${shard}`);
          }
        }
      }
    }
    /** The jobs of a place: one job per package, whole or in all its shards. */
    const place = (core: string[], plugin: string[], rest: string) =>
      Object.fromEntries(names.map((name) => [name, name === SPLIT_CORE ? core : name === SPLIT_PLUGIN ? plugin : [rest]]));
    const cut = (key: string, total: number) => Array.from({ length: total }, (_, at) => `${key} #${at + 1}`);
    expect(found).toEqual({
      'Linux 22': place(cut('test-core', 4), cut('test-plugin', 3), 'test'),
      'Linux 24': place(cut('test-core', 2), ['test-plugin'], 'test'),
      'Linux 26': place(cut('test-core', 2), ['test-plugin'], 'test'),
      'TypeScript 6 22': place(['typescript-6-core'], ['typescript-6'], 'typescript-6'),
      'Windows 22': place(cut('windows-core', 2), ['windows-plugin'], 'windows-packages'),
    });
  });

  it('split: typescript-6-core', () => {
    const jobs = loadJobs(SPLIT_CI);
    const core = jobs['typescript-6-core'];
    expect(core, 'ci.yml has no job typescript-6-core').toBeDefined();
    expect(core?.name).toBe('TypeScript 6 core (Node 22)');
    expect(core?.runsOn).toBe('ubuntu-latest');
    expect(core?.needs).toEqual([]);
    expect(core?.steps.find((step) => step.uses === SETUP)?.with['node-version']).toBe(22);
    expect(core?.steps.filter((step) => step.if !== undefined || step.continueOnError)).toEqual([]);
    expect(runs(core!)).toEqual([USE_TYPESCRIPT_6, 'pnpm build', `pnpm --filter ${SPLIT_CORE} run test`]);
    expect(runs(jobs['typescript-6']!)).toEqual([
      USE_TYPESCRIPT_6,
      'pnpm build',
      `pnpm --filter ${SPLIT_CORE} exec vitest run tests/compiler`,
      `${TS_VERSION_ASSERT} && node scripts/ci/consumer-types-scale.mjs 10000 --distinct`,
      'pnpm typecheck',
      TS6_REST_TEST,
    ]);
  });

  it('split: typescript-7-1-e2e', () => {
    const jobs = loadJobs(SPLIT_CI);
    const job = jobs['typescript-7-1-e2e'];
    expect(job, 'ci.yml has no job typescript-7-1-e2e').toBeDefined();
    expect(job?.runsOn).toBe('ubuntu-latest');
    expect(job?.needs).toEqual([]);
    expect(job?.steps.find((step) => step.uses === SETUP)?.with['node-version']).toBe(22);
    expect(job?.steps.filter((step) => step.if !== undefined || step.continueOnError)).toEqual([]);
    expect(runs(job!)).toEqual([USE_TYPESCRIPT_6, ALIAS_ASSERT, 'pnpm build', LINK_TS71, TS_VERSION_ASSERT, TS71_E2E]);
    expect(runs(jobs['typescript-7-1']!)).toEqual([
      USE_TYPESCRIPT_6,
      ALIAS_ASSERT,
      'pnpm build',
      `pnpm --filter ${SPLIT_CORE} exec vitest run tests/compiler`,
      `pnpm --filter ${SPLIT_CORE} exec vitest run tests/selectBinding.test.ts tests/typescriptSupport.test.ts`,
      `pnpm --filter ${SPLIT_PLUGIN} exec vitest run tests/tscGuard.test.ts tests/transformer7.test.ts`,
      'pnpm --filter @djodjonx/neosyringe-cli exec vitest run tests/cli-on-ts71.test.ts',
      'node scripts/ci/consumer-dist.mjs --typescript 7.1.2',
      'pnpm exec vitest run tests/e2e/plugin-on-ts71.test.ts',
      'NEOSYRINGE_EXPECT_BINDING=typescript-native pnpm exec vitest run tests/ci/setup-examples.test.ts -t "each example"',
      'pnpm --filter neosyringe-vscode exec vitest run tests/compilerChoice.test.ts tests/diagnostics-on-ts71.test.ts',
      LINK_TS71,
      TS_VERSION_ASSERT,
    ]);
  });

  it('split: version asserts', () => {
    const jobs = loadJobs(SPLIT_CI);
    for (const key of ['typescript-6', 'typescript-6-core', 'typescript-6-e2e', 'typescript-7-1', 'typescript-7-1-e2e']) {
      const commands = jobs[key] === undefined ? [] : runs(jobs[key]!);
      const buildAt = commands.indexOf('pnpm build');
      const overrideAt = commands.findIndex((command) => command === USE_TYPESCRIPT_6);
      expect(overrideAt, `${key}: overrides and asserts 6.0.3`).toBeGreaterThanOrEqual(0);
      expect(buildAt, `${key}: before the build`).toBeGreaterThan(overrideAt);
      if (key.startsWith('typescript-7-1')) {
        expect(commands.indexOf(ALIAS_ASSERT), `${key}: asserts the alias`).toBeGreaterThan(overrideAt);
        expect(buildAt, `${key}: alias before the build`).toBeGreaterThan(commands.indexOf(ALIAS_ASSERT));
      }
    }
  });

  it('split: required needs', () => {
    const needs = loadJobs(SPLIT_CI).required?.needs ?? [];
    expect(needs).toEqual(expect.arrayContaining(NEW_JOBS));
    for (const key of NEW_JOBS) {
      for (const result of ['failure', 'cancelled', 'skipped']) {
        const ran = spawnSync(process.execPath, ['scripts/ci/required-results.mjs'], {
          cwd: root,
          encoding: 'utf8',
          env: { ...process.env, JOB_RESULTS: JSON.stringify(Object.fromEntries(needs.map((need) => [need, { result: need === key ? result : 'success' }]))) },
        });
        expect(ran.status, `${key} ${result}`).toBe(1);
        expect(ran.stderr, `${key} ${result}`).toContain(`${key}=${result}`);
      }
    }
  });

  it('split: matrices and timeouts', () => {
    const jobs = loadJobs(SPLIT_CI);
    const matrixed = Object.keys(jobs).filter((key) => strategyOf(key).matrix !== undefined);
    expect(matrixed.sort()).toEqual([
      'bun', 'direct-run', 'distribution', 'e2e', 'test', 'test-ci', 'test-core', 'test-plugin',
      'typescript-6-e2e', 'typescript-7-1-e2e', 'windows-core', 'windows-e2e',
    ]);
    for (const key of matrixed) expect(strategyOf(key)['fail-fast'], `${key}: fail-fast`).toBe(false);
    const timeouts = Object.fromEntries(Object.entries(jobs).flatMap(([key, job]) => (job.timeoutMinutes === undefined ? [] : [[key, job.timeoutMinutes]])));
    expect(timeouts).toEqual({
      'historical-migration': 20,
      'windows-core': 30,
      'windows-packages': 30,
      'windows-plugin': 30,
      'windows-e2e': 30,
      'official-templates': 30,
      'direct-run': 30,
      bun: 30,
      examples: 30,
    });
  });

  it('split: pages and citations', () => {
    const coreCover = () => String(ciLine('test-core', `run: ${CORE_SHARD_COVERAGE}`));
    const coreBare = () => String(ciLine('test-core', `run: ${CORE_SHARD}`));
    const coreMerge = () => String(ciLine('test-core-coverage', `run: ${CORE_MERGE}`));
    const pluginCover = () => String(ciLine('test-plugin', `run: ${PLUGIN_SHARD_COVERAGE}`));
    const pluginBare = () => String(ciLine('test-plugin', `run: ${PLUGIN_TEST}`));
    const pluginMerge = () => String(ciLine('test-plugin-coverage', `run: ${PLUGIN_MERGE}`));
    const restCover = () => String(ciLine('test', `run: ${REST_COVERAGE}`));
    const testNode = () => ciStart('test', 'node-version');
    const coreMatrix = () => `${ciLine('test-core', 'matrix:')}-${ciLine('test-core', '- { node-version: 26, shard: 2, shards: 2 }')}`;
    const pluginMatrix = () => `${ciLine('test-plugin', 'matrix:')}-${ciLine('test-plugin', '- { node-version: 26, shard: 1, shards: 1 }')}`;
    const contracts = () => String(ciLine('test-ci', `run: pnpm test:ci ${HALF}`));
    const windows = () => ['windows-core', 'windows-packages', 'windows-plugin', 'windows-e2e'].map(jobLines);

    /** Per page, each line that cites ci.yml and what it must cite. The page holds no other citation. */
    const pages: Array<[string, Array<[string, string[]]>]> = [
      ['RELEASE.md', [
        ['Le job CI `test` déclare', [testNode()]],
        ['Les jobs `e2e`, `consumer-types` et `distribution`', ['e2e', 'consumer-types', 'distribution'].map((key) => ciStart(key, 'node-version'))],
        ['Le job `distribution` le lance après `check-dist`', [ciSteps('distribution', 'Check published entries', 'Consumer distribution')]],
      ]],
      ['contributing/release/compatibility.md', [
        ['- Node 22, Node 24 and Node 26 on `ubuntu-latest`', [
          `${ciLine('test', 'runs-on: ubuntu-latest')}-${testNode()}`,
          restCover(), coreCover(), coreBare(), coreMerge(), pluginCover(), pluginBare(), pluginMerge(), contracts(),
        ]],
        ['- The e2e job pins Node 22', [ciStart('e2e', 'node-version')]],
        ['- TypeScript 5.9.3, 6.0.3 and 7.1.2.', ['distribution', 'typescript-6', 'typescript-6-e2e', 'typescript-6-core'].map(jobLines)],
        ['- Windows:', [...windows(), ciStart('required', 'needs:')]],
        ['- What CI runs.', [testNode(), coreMatrix(), pluginMatrix(), coreCover(), coreMerge(), pluginCover(), pluginMerge()]],
        ['- What the runtime needs. `await using` itself', [coreMatrix()]],
        ['- Cancellation signal (topic 19).', [testNode()]],
        ['- The new consumer fixtures run in CI', [
          ciSteps('consumer-types', 'Positive consumer types', 'Negative UI serialize consumer types'),
          ciSteps('consumer-types', 'Positive consumer types from the packed archive', 'Negative UI serialize consumer types from the packed archive'),
        ]],
        ['- A Node 24 run of the candidate.', [testNode()]],
        ['- A TypeScript version outside the declared range.', [ciSteps('distribution', 'TypeScript above the range', 'TypeScript above the range')]],
      ]],
      ['contributing/release/production-support.md', [['| Windows |', windows()]]],
      ['contributing/benchmarks/G15-light-loading.md', [['The cold-import test loads the plugin', [contracts()]]]],
      ['contributing/benchmarks/topic-02-13.md', [['`--pack` sans valeur', [
        ciSteps('consumer-types', 'Scale consumer types 1000 from the packed archive', 'Scale consumer types 10000 distinct classes from the packed archive'),
      ]]]],
    ];
    for (const [file, lines] of pages) {
      for (const [marker, expected] of lines) {
        expect(ciCitations(pageLine(file, marker)), `${file}: ${marker}`).toEqual([...expected].sort());
      }
      expect(ciCitations(readFileSync(path.join(root, file), 'utf8')), `${file}: no other citation`).toEqual(lines.flatMap(([, expected]) => expected).sort());
    }

    const composition = pageLine('contributing/release/qualification.md', 'The proof `integration-composition` runs');
    expect(ciCitations(composition)).toEqual([coreCover(), coreBare()].sort());
    const ledger = JSON.parse(readFileSync(path.join(root, 'contributing/release/qualification-ledger.json'), 'utf8')) as { entries: Array<{ id: string; missing?: string }> };
    const unit = ledger.entries.find((entry) => entry.id === 'unit')?.missing ?? '';
    expect(ciCitations(unit)).toEqual([coreCover(), coreMerge(), restCover(), pluginCover(), pluginMerge()].sort());

    const compatibility = readFileSync(path.join(root, 'contributing/release/compatibility.md'), 'utf8');
    for (const key of NEW_JOBS) expect(compatibility, `compatibility.md names ${key}`).toContain(`\`${key}\``);
    for (const key of ['test-plugin', 'test-plugin-coverage']) expect(unit, `the unit row names ${key}`).toContain(`\`${key}\``);
    expect(pageLine('contributing/release/production-support.md', '| Windows |')).toContain('`windows-plugin`');
  });
});
