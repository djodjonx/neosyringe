// The lint runs every rule `.oxlintrc.json` lists, the type-aware ones included.
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { configuredRules, lint, root, ruleCountError, rulesRun } from './helpers/lint-rules';

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  dirs.length = 0;
});

/** A folder outside the repository: its lint configuration, a small tsconfig and one source file. */
function project(file: string, source: string): string {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-lint-')));
  dirs.push(dir);
  copyFileSync(path.join(root, '.oxlintrc.json'), path.join(dir, '.oxlintrc.json'));
  writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify({
    compilerOptions: { strict: true, target: 'ESNext', module: 'ESNext', moduleResolution: 'bundler', noEmit: true },
    include: ['**/*'],
  }));
  mkdirSync(path.join(dir, path.dirname(file)), { recursive: true });
  writeFileSync(path.join(dir, file), source);
  return dir;
}

let repository: number | undefined;
/** One lint of the repository for the tests that read its rule count. */
function repositoryRulesRun(): number {
  repository ??= rulesRun(lint(root).output);
  return repository;
}

describe('lint rules', () => {
  it('fails on a promise that is not awaited and passes with await', () => {
    const source = (call: string) =>
      `async function save(): Promise<void> {}\n\nexport async function run(): Promise<void> {\n  ${call}\n}\n`;

    const floating = lint(project('a.ts', source('save();')));
    expect(floating.output).toContain('no-floating-promises');
    expect(floating.status).not.toBe(0);

    const awaited = lint(project('a.ts', source('await save();')));
    expect(awaited.output).not.toContain('no-floating-promises');
    expect(awaited.status).toBe(0);
  }, 150_000);

  it('runs every configured rule on the repository', () => {
    expect(repositoryRulesRun()).toBe(configuredRules());
  }, 90_000);

  it('the rule count check passes on the repository and fails with one rule less', () => {
    const run = repositoryRulesRun();
    const configured = configuredRules();

    expect(ruleCountError(run, configured)).toBeUndefined();
    expect(ruleCountError(run - 1, configured)).toBe(
      `the lint ran ${configured - 1} rules, the configuration lists ${configured}`,
    );
  }, 90_000);

  it('fails on an implied eval in a package source and passes in a test folder', () => {
    const source = "export const one = new Function('return 1');\n";
    const run = (file: string) => lint(project(file, source));

    for (const file of ['packages/x/src/a.ts', 'scripts/other.mjs']) {
      const refused = run(file);
      expect(refused.output, file).toContain('no-implied-eval');
      expect(refused.status, file).not.toBe(0);
    }

    for (const file of ['packages/x/tests/a.ts', 'tests/a.ts', 'audit/historical/a.mjs', 'scripts/measure-t17-size.mjs']) {
      const allowed = run(file);
      expect(allowed.output, file).not.toContain('no-implied-eval');
      expect(allowed.status, file).toBe(0);
    }
  }, 400_000);
});
