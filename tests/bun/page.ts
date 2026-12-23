import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect } from 'vitest';
import { execute, type Command, type Ran } from '../ci/helpers/npm-registry';

/**
 * What a reader of the setup page of a runtime does, in the order of the page: each line of a `bash` block is a command, each
 * `<<<` include is a file written at the path that the text above it names.
 */
export type Step =
  | { readonly kind: 'run'; readonly command: string }
  | { readonly kind: 'write'; readonly file: string; readonly text: string };

/** A file of a project, as a sentence of a page names it. */
const FILE = /[\w-]+(?:[./][\w-]+)*\.(?:json|toml|ts)\b/g;

/** The include of `target` under the line `label`, which must name the path of the file in its project, and no other file. */
function included(root: string, runtime: string, target: string, label: string): Step {
  const source = path.join(root, 'docs', target.replace(/^@\//, ''));
  const file = path.relative(path.join(root, 'examples/setup', runtime), source).split(path.sep).join('/');
  const named = label.match(FILE) ?? [];
  if (named.length !== 1 || named[0] !== file) throw new Error(`the line above <<< ${target} must name ${file}, and no other file: "${label}"`);
  return { kind: 'write', file: named[0], text: readFileSync(source, 'utf8') };
}

/** The steps of `docs/guide/setup/<runtime>.md`, none while the page does not exist. */
export function pageSteps(root: string, runtime: 'bun' | 'deno'): Step[] {
  const page = path.join(root, `docs/guide/setup/${runtime}.md`);
  if (!existsSync(page)) return [];
  const steps: Step[] = [];
  let shell = false;
  let label = '';
  for (const line of readFileSync(page, 'utf8').split('\n')) {
    if (shell) {
      if (line === '```') shell = false;
      else if (line !== '') steps.push({ kind: 'run', command: line });
    } else if (line === '```bash') {
      shell = true;
      label = '';
    } else if (line.startsWith('<<<')) {
      steps.push(included(root, runtime, line.slice(3).trim(), label));
      label = '';
    } else if (line !== '') label = line;
  }
  return steps;
}

export const commandsOf = (steps: readonly Step[]): string[] => steps.flatMap((step) => (step.kind === 'run' ? [step.command] : []));

/**
 * `command` without `NODE_PATH`. `pnpm exec` sets it to the folders of this repository: with it, a page that installs no plugin
 * still finds the one of the workspace.
 */
function asReader(command: Command): Command {
  const env = { ...command.env };
  delete env.NODE_PATH;
  return { ...command, env };
}

/**
 * The steps run in `directory`, which starts empty. `shell` is the command of one line of a block: each one exits 0. Returns
 * what each command printed.
 */
export async function followPage(steps: readonly Step[], directory: string, shell: (line: string) => Command): Promise<Map<string, Ran>> {
  mkdirSync(directory, { recursive: true });
  expect(readdirSync(directory), 'the directory is empty').toEqual([]);
  const ran = new Map<string, Ran>();
  for (const step of steps) {
    if (step.kind === 'write') {
      mkdirSync(path.dirname(path.join(directory, step.file)), { recursive: true });
      writeFileSync(path.join(directory, step.file), step.text);
      continue;
    }
    const done = await execute(asReader(shell(step.command)));
    expect(done.status, `${step.command}\nexit ${String(done.status)}\n${done.stdout}\n${done.stderr}`).toBe(0);
    ran.set(step.command, done);
  }
  return ran;
}
