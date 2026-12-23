import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

/** The Deno or Node of the suite, read from the environment. A missing or wrong one throws: the suite fails, it never skips. */
export interface DirectRuntime {
  readonly name: 'deno' | 'node';
  readonly path: string;
  readonly version: string;
}

/** What `--version` prints: `deno 2.9.9 (...)`, or `v22.18.0` for Node. */
const VERSION = { deno: /^deno (\S+)/, node: /^v(\S+)/ };

export function findRuntime(env: Readonly<Record<string, string | undefined>> = process.env): DirectRuntime {
  const name = env.NEOSYRINGE_RUNTIME;
  if (name !== 'deno' && name !== 'node') throw new Error(`NEOSYRINGE_RUNTIME must be deno or node, it is ${name ?? 'not set'}.`);
  const binary = env.NEOSYRINGE_RUNTIME_BIN;
  if (binary === undefined || binary === '') throw new Error(`NEOSYRINGE_RUNTIME_BIN is not set: give the path of the ${name} to test.`);
  if (!existsSync(binary)) throw new Error(`NEOSYRINGE_RUNTIME_BIN: no file is at ${binary}.`);
  const expected = env.NEOSYRINGE_EXPECT_RUNTIME;
  if (expected === undefined || expected === '') throw new Error(`NEOSYRINGE_EXPECT_RUNTIME is not set: give the version of the ${name} to test.`);
  const asked = spawnSync(binary, ['--version'], { encoding: 'utf8', timeout: 60_000 });
  if (asked.status !== 0) throw new Error(`\`${binary} --version\` failed. ${asked.error?.message ?? asked.stderr}`);
  const version = VERSION[name].exec(asked.stdout.trim())?.[1];
  if (version === undefined) throw new Error(`${binary} is not ${name}: \`--version\` printed ${asked.stdout.trim()}.`);
  if (version !== expected) throw new Error(`NEOSYRINGE_EXPECT_RUNTIME is ${expected}, ${binary} is ${name} ${version}.`);
  return { name, path: binary, version };
}
