import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

interface Step {
  uses?: string;
  run?: string;
  with?: Record<string, unknown>;
  if?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function docsSteps(): Step[] {
  const workflow: unknown = parse(readFileSync(path.join(root, '.github/workflows/ci.yml'), 'utf8'));
  if (!isRecord(workflow) || !isRecord(workflow.jobs) || !isRecord(workflow.jobs.docs)) throw new Error('no docs job');
  const steps = workflow.jobs.docs.steps;
  if (!Array.isArray(steps)) throw new Error('no steps');
  return steps.map((step): Step => {
    const record = isRecord(step) ? step : {};
    return {
      uses: typeof record.uses === 'string' ? record.uses : undefined,
      run: typeof record.run === 'string' ? record.run.trim() : undefined,
      with: isRecord(record.with) ? record.with : undefined,
      if: typeof record.if === 'string' ? record.if : undefined,
    };
  });
}

function scripts(): Record<string, string> {
  const parsed: unknown = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  const found = isRecord(parsed) && isRecord(parsed.scripts) ? parsed.scripts : {};
  return Object.fromEntries(Object.entries(found).flatMap(([name, value]) => (typeof value === 'string' ? [[name, value]] : [])));
}

describe('docs visual check wiring', () => {
  it('the Docs job installs Chromium, runs the fixtures, the check, then uploads the PNGs (A8)', () => {
    const steps = docsSteps();
    const at = (match: (step: Step) => boolean): number => steps.findIndex(match);
    const build = at((step) => step.run === 'pnpm docs:build');
    const urls = at((step) => step.run === 'node scripts/docs/check-urls.mjs docs/.vitepress/dist');
    const install = at((step) => (step.run ?? '').startsWith('pnpm exec playwright install') && (step.run ?? '').includes('chromium'));
    const fixtures = at((step) => step.run === 'pnpm test:docs-visual');
    const check = at((step) => step.run === 'node scripts/docs/visual-check.mjs docs/.vitepress/dist --out docs-visual');
    const upload = at((step) => step.uses?.startsWith('actions/upload-artifact@') === true);
    expect(build, 'build').toBeGreaterThanOrEqual(0);
    expect(urls, 'check-urls').toBeGreaterThan(build);
    expect(install, 'install Chromium').toBeGreaterThan(urls);
    expect(fixtures, 'fixtures').toBeGreaterThan(install);
    expect(check, 'check').toBeGreaterThan(fixtures);
    expect(upload, 'upload').toBeGreaterThan(check);
    expect(steps[upload]?.uses).toMatch(/^actions\/upload-artifact@[0-9a-f]{40}$/);
    expect(steps[upload]?.with?.path).toBe('docs-visual');
    const lines = readFileSync(path.join(root, 'scripts/docs/visual-check.mjs'), 'utf8').split('\n');
    const header = lines.slice(0, lines.findIndex((line) => !line.startsWith('//'))).join('\n');
    expect(header, 'the script header').toContain('node scripts/docs/visual-check.mjs docs/.vitepress/dist');
  });

  it('the Docs job runs the visual check without --report and uploads the PNGs after a failure', () => {
    const steps = docsSteps();
    const checks = steps.filter((step) => (step.run ?? '').startsWith('node scripts/docs/visual-check.mjs'));
    expect(checks.map((step) => step.run)).toEqual(['node scripts/docs/visual-check.mjs docs/.vitepress/dist --out docs-visual']);
    expect(checks[0]?.run).not.toContain('--report');
    const check = steps.indexOf(checks[0]!);
    const upload = steps.findIndex((step) => step.uses?.startsWith('actions/upload-artifact@') === true);
    expect(upload, 'the upload runs after the check').toBeGreaterThan(check);
    // A step after a failed one is skipped unless its `if` says otherwise: the PNGs are the evidence of the failure.
    expect(steps[upload]?.if?.replace(/\s+/g, '')).toMatch(/^(\$\{\{!cancelled\(\)\}\}|\$\{\{always\(\)\}\}|always\(\)|!cancelled\(\))$/);
  });

  it('test:docs-visual runs tests/docs-visual and test:ci does not collect it (A9)', () => {
    const all = scripts();
    expect(all['test:docs-visual']).toBe('vitest run tests/docs-visual');
    expect(all['test:ci']).toBe('vitest run tests/ci');
    const listed = spawnSync('pnpm', ['exec', 'vitest', 'list', '--filesOnly', 'tests/ci'], { cwd: root, encoding: 'utf8' });
    expect(listed.status, listed.stderr).toBe(0);
    expect(listed.stdout).toContain('tests/ci/docs-visual-check.test.ts');
    expect(listed.stdout).not.toContain('tests/docs-visual');
  }, 60_000);

  it('the Docs job runs the page of the extension in the Chromium it installed, apart from the unit suite', () => {
    expect(scripts()['test:webview']).toBe('pnpm --filter neosyringe-vscode run test:webview');
    const steps = docsSteps();
    const install = steps.findIndex((step) => (step.run ?? '').startsWith('pnpm exec playwright install'));
    expect(steps.findIndex((step) => step.run === 'pnpm test:webview')).toBeGreaterThan(install);
    const extension = path.join(root, 'packages/vscode-extension');
    const files = (...args: string[]): string => {
      const listed = spawnSync('pnpm', ['exec', 'vitest', 'list', '--filesOnly', ...args], { cwd: extension, encoding: 'utf8' });
      expect(listed.status, listed.stderr).toBe(0);
      return listed.stdout;
    };
    expect(files()).not.toContain('tests/webview');
    expect(files('--config', 'vitest.webview.config.ts').trim()).toBe('tests/webview/container-map.test.ts');
  }, 60_000);
});
