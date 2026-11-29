import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

interface Step {
  name?: string;
  uses?: string;
  run?: string;
  continueOnError: boolean;
  with: Record<string, string | number>;
}

interface Job {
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
    name: typeof value.name === 'string' ? value.name : undefined,
    uses: typeof value.uses === 'string' ? value.uses : undefined,
    run: typeof value.run === 'string' ? value.run : undefined,
    continueOnError: value['continue-on-error'] === true,
    with: withValues,
  };
}

function asJob(value: unknown): Job {
  if (!isRecord(value)) throw new Error('workflow job is not an object');
  return {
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
    const e2eAt = commands.indexOf('pnpm test:e2e');
    expect(buildAt).toBeGreaterThanOrEqual(0);
    expect(e2eAt).toBeGreaterThan(buildAt);
    expect(e2e!.continueOnError).toBe(false);
    const e2eStep = e2e!.steps.find((step) => step.run === 'pnpm test:e2e');
    expect(e2eStep?.continueOnError).toBe(false);
    const setup = e2e!.steps.find((step) => step.uses === './.github/actions/setup-node-pnpm');
    expect(String(setup?.with['node-version'])).toBe('22');
  });

  it('T13-A05 publish needs verify', () => {
    const jobs = loadJobs('.github/workflows/release.yml');
    const publishing = ['publish', 'publish-vscode', 'update-examples'];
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
    const verifyCommands = runs(jobs.verify!);
    expect(verifyCommands).toContain('pnpm build');
    expect(verifyCommands).toContain('pnpm lint');
    expect(verifyCommands).toContain('pnpm typecheck');
    expect(verifyCommands).toContain('pnpm test:coverage');
    expect(verifyCommands).toContain('pnpm test:ci');
    expect(verifyCommands).toContain('pnpm test:e2e');
    expect(verifyCommands).toContain('node scripts/ci/consumer-types.mjs tests/consumer-types/positive');
    expect(verifyCommands).toContain(
      'node scripts/ci/consumer-types.mjs tests/consumer-types/negative --expect-file expected-diagnostic.txt',
    );
    expect(verifyCommands).toContain('node scripts/ci/check-dist.mjs');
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
    const release = runs(loadJobs('.github/workflows/release.yml').verify!);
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
    const release = runs(loadJobs('.github/workflows/release.yml').verify!);
    for (const command of [positive, negative]) {
      expect(release.filter((candidate) => candidate === command), `release verify: ${command}`).toHaveLength(1);
    }
  });

  it('T15 distribution runs consumer-dist after check-dist', () => {
    const commands = runs(loadJobs('.github/workflows/ci.yml').distribution!);
    const checkAt = commands.indexOf('node scripts/ci/check-dist.mjs');
    const consumerAt = commands.indexOf('node scripts/ci/consumer-dist.mjs');
    expect(checkAt).toBeGreaterThanOrEqual(0);
    expect(consumerAt).toBeGreaterThan(checkAt);
  });

  it('T13-A06 required aggregator', () => {
    const jobs = loadJobs('.github/workflows/ci.yml');
    const required = jobs.required;
    expect(required?.if).toBe('always()');
    expect(required?.needs).toEqual(['test', 'security', 'e2e', 'consumer-types', 'distribution']);
    expect(runs(required!)).toContain('node scripts/ci/required-results.mjs');
    expect(runs(jobs.test!)).toContain('pnpm test:ci');
    // The check sits in the Lint step, not in a step of its own: a new line would move every line of ci.yml that the docs cite (B9 below).
    expect(runs(jobs.test!).some((command) => command.includes('node scripts/ci/no-unsafe-types.mjs --candidate-sources'))).toBe(true);

    const skipped = spawnSync(process.execPath, ['scripts/ci/required-results.mjs'], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, JOB_RESULTS: JSON.stringify({ security: { result: 'skipped' } }) },
    });
    expect(skipped.status).toBe(1);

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

  it('historical migration job is informative and not required', () => {
    const jobs = loadJobs('.github/workflows/ci.yml');
    const job = jobs['historical-migration'];
    expect(job?.continueOnError).toBe(true);
    expect(job?.timeoutMinutes).toBe(20);
    expect(jobs.required?.needs ?? []).not.toContain('historical-migration');
  });

  it('T13-A06 jobs that run repo scripts check out first', () => {
    const files = ['.github/workflows/ci.yml', '.github/workflows/release.yml'];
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

  it('B9 test matrix is 20, 22, 24', () => {
    const parsed: unknown = parse(readFileSync(path.join(root, '.github/workflows/ci.yml'), 'utf8'));
    if (!isRecord(parsed) || !isRecord(parsed.jobs)) throw new Error('no jobs in ci.yml');
    const test = parsed.jobs.test;
    if (!isRecord(test) || !isRecord(test.strategy) || !isRecord(test.strategy.matrix)) throw new Error('the test job has no matrix');
    expect(test.strategy.matrix['node-version']).toEqual([20, 22, 24]);
    // docs/release/compatibility.md cites this line.
    expect(readFileSync(path.join(root, '.github/workflows/ci.yml'), 'utf8').split('\n')[14]).toBe('        node-version: [20, 22, 24]');
  });

  it('B9 every continue-on-error is allow-listed and carries a same-line reason', () => {
    // A new continue-on-error fails here until it is added with the reason of its line.
    const allowed: Record<string, string[]> = {
      '.github/workflows/ci.yml': ['Audit dependencies', 'historical-migration'],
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
    expect(ci[56]).toMatch(/^\s+continue-on-error: true # continue-on-error: /);
    expect(ci[66]).toBe('          node-version: 22');
    expect(ci[169]).toMatch(/^\s+continue-on-error: true # continue-on-error: /);
  });
});
