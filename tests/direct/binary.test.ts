import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { findRuntime } from './binary';

const made: string[] = [];

afterEach(() => {
  for (const directory of made.splice(0)) rmSync(directory, { recursive: true, force: true });
});

function folder(): string {
  const directory = mkdtempSync(path.join(tmpdir(), 'direct-binary-'));
  made.push(directory);
  return directory;
}

/** A script that answers `--version` with `output`. */
function fake(output: string): string {
  const file = path.join(folder(), 'runtime');
  writeFileSync(file, `#!/bin/sh\necho "${output}"\n`);
  chmodSync(file, 0o755);
  return file;
}

describe.runIf(process.platform !== 'win32')('the runtime of the direct suite', () => {
  it('a missing or wrong runtime fails', () => {
    const deno = fake('deno 2.9.9 (stable, release, aarch64-apple-darwin)');
    const node = fake('v22.18.0');
    const env = { NEOSYRINGE_RUNTIME: 'deno', NEOSYRINGE_RUNTIME_BIN: deno, NEOSYRINGE_EXPECT_RUNTIME: '2.9.9' };

    expect(findRuntime(env)).toEqual({ name: 'deno', path: deno, version: '2.9.9' });
    expect(findRuntime({ NEOSYRINGE_RUNTIME: 'node', NEOSYRINGE_RUNTIME_BIN: node, NEOSYRINGE_EXPECT_RUNTIME: '22.18.0' })).toEqual({ name: 'node', path: node, version: '22.18.0' });

    expect(() => findRuntime({})).toThrow('NEOSYRINGE_RUNTIME must be deno or node');
    expect(() => findRuntime({ ...env, NEOSYRINGE_RUNTIME: 'bun' })).toThrow('NEOSYRINGE_RUNTIME must be deno or node, it is bun');
    expect(() => findRuntime({ ...env, NEOSYRINGE_RUNTIME_BIN: undefined })).toThrow('NEOSYRINGE_RUNTIME_BIN is not set');
    const missing = path.join(folder(), 'no-runtime');
    expect(() => findRuntime({ ...env, NEOSYRINGE_RUNTIME_BIN: missing })).toThrow(`no file is at ${missing}`);
    expect(() => findRuntime({ ...env, NEOSYRINGE_EXPECT_RUNTIME: undefined })).toThrow('NEOSYRINGE_EXPECT_RUNTIME is not set');
    expect(() => findRuntime({ ...env, NEOSYRINGE_EXPECT_RUNTIME: '2.8.3' })).toThrow(`NEOSYRINGE_EXPECT_RUNTIME is 2.8.3, ${deno} is deno 2.9.9`);
    expect(() => findRuntime({ ...env, NEOSYRINGE_RUNTIME_BIN: node })).toThrow(`${node} is not deno`);
  });
});
