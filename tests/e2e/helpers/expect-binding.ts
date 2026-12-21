import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMainThread } from 'node:worker_threads';
import { expect } from 'vitest';

/**
 * A vitest setup file (root `vitest.config.ts`). With `NEOSYRINGE_EXPECT_BINDING` set it fails each file of tests/e2e whose core
 * selects another binding, and, once per run, checks in a node child the built core, plugin and CLI. Without the env, or for a
 * file outside tests/e2e, it does nothing and loads nothing.
 *
 * What it proves: the binding that core selects from the compiler it finds, in this process and in the children that start from the
 * packages. It cannot see a program that a test built with its own classic `typescript` and handed to the Analyzer: that is
 * tests/ci/e2e-binding.test.ts, which refuses a classic program in a file that reaches core.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../../..');
const expected = process.env.NEOSYRINGE_EXPECT_BINDING;
const testPath = (expect.getState().testPath ?? '').split(path.sep).join('/');

if (expected !== undefined && expected !== '' && testPath.includes('/tests/e2e/')) {
  const { selectBinding } = await import('../../../packages/core/src/bindings/typescript-classic/select');
  const picked = selectBinding();
  if ('unsupported' in picked) throw new Error(`NEOSYRINGE_EXPECT_BINDING=${expected}, but core selects no binding: ${picked.unsupported}`);
  if (picked.binding.id !== expected) {
    throw new Error(`NEOSYRINGE_EXPECT_BINDING=${expected}, but core selects ${picked.binding.id} (TypeScript ${picked.binding.version}).`);
  }
  if (firstOfTheRun(expected)) checkDists(expected);
}

/** True for one file of the run: the first to create the marker folder of its run (the main process is the same for every worker). */
function firstOfTheRun(binding: string): boolean {
  const run = isMainThread ? process.ppid : process.pid;
  try {
    mkdirSync(path.join(tmpdir(), `neosyringe-expect-binding-${run}-${binding}`));
    return true;
  } catch {
    return false;
  }
}

function checkDists(binding: string): void {
  const child = spawnSync(process.execPath, [path.join(here, 'binding-report.mjs'), repo], { encoding: 'utf8', timeout: 60_000 });
  if (child.status !== 0) throw new Error(`The child that reads the built dists failed:\n${child.stdout}\n${child.stderr}`);
  const report = JSON.parse(child.stdout.trim().split('\n').pop() ?? '{}') as Record<string, { version: string; binding: string }>;
  const wrong = Object.entries(report).filter(([, found]) => found.binding !== binding);
  const names = Object.keys(report).sort().join(',');
  if (names !== 'cli,core,unplugin' || wrong.length > 0) {
    const lines = Object.entries(report).map(([name, found]) => `${name}: ${found.binding} (TypeScript ${found.version})`);
    throw new Error(`NEOSYRINGE_EXPECT_BINDING=${binding}, but a built package reads another compiler:\n${lines.join('\n')}`);
  }
}
