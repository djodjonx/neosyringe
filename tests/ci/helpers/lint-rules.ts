// Runs the command of the `lint` script of package.json and reads what it says.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

type Severity = string | number;

/** How many rules `.oxlintrc.json` lists as not `off`. */
export function configuredRules(): number {
  const { rules } = JSON.parse(readFileSync(path.join(root, '.oxlintrc.json'), 'utf8')) as {
    rules: Record<string, Severity | [Severity, ...unknown[]]>;
  };
  return Object.values(rules).filter((rule) => {
    const severity = Array.isArray(rule) ? rule[0] : rule;
    return severity !== 'off' && severity !== 'allow' && severity !== 0;
  }).length;
}

/** The `lint` script, run in `cwd` with the binaries of the repository first in PATH. */
export function lint(cwd: string): { status: number | null; output: string } {
  const { scripts } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')) as {
    scripts: { lint: string };
  };
  const result = spawnSync(scripts.lint, {
    cwd,
    shell: true,
    encoding: 'utf8',
    env: { ...process.env, PATH: `${path.join(root, 'node_modules/.bin')}${path.delimiter}${process.env['PATH']}` },
    timeout: 60_000,
    killSignal: 'SIGKILL',
    maxBuffer: 32 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

/** The number of rules the lint says it ran. */
export function rulesRun(output: string): number {
  const count = /with (\d+) rules/.exec(output)?.[1];
  if (count === undefined) throw new Error(`the lint printed no rule count:\n${output.slice(-2000)}`);
  return Number(count);
}

/** Why the lint did not run what is configured, or `undefined` when it did. */
export function ruleCountError(run: number, configured: number): string | undefined {
  return run === configured ? undefined : `the lint ran ${run} rules, the configuration lists ${configured}`;
}
