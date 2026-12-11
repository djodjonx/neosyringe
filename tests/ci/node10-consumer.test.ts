import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { placeArchives } from './helpers/archives';

// A3: a consumer on TypeScript 5.9.3 with `moduleResolution: node10` imports `core/analyzer` and `ui/serialize` from
// the installed archives of the pack. `node10` ignores `exports`: the subpaths resolve through `typesVersions`.
// TypeScript 6 answers TS5107 for node10 (out of scope).

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
// Packs two packages, then runs npm install and tsc: slower than the default 5 s.
const TEST_TIMEOUT = 300_000;

const scratches: string[] = [];

function scratch(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'node10-consumer-'));
  scratches.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of scratches.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('node10 consumer', () => {
  it('node10 on TypeScript 5.9.3 imports both subpaths from the packed archives', () => {
    const archives = scratch();
    placeArchives(archives, undefined, root, ['core', 'ui']);
    const dependencies: Record<string, string> = { typescript: '5.9.3' };
    for (const file of readdirSync(archives)) {
      const name = file.startsWith('djodjonx-neosyringe-ui-') ? '@djodjonx/neosyringe-ui' : '@djodjonx/neosyringe-core';
      dependencies[name] = `file:${path.join(archives, file)}`;
    }
    const consumer = scratch();
    writeFileSync(path.join(consumer, 'package.json'), `${JSON.stringify({ name: 'node10-consumer', private: true, dependencies }, null, 2)}\n`);
    const installed = spawnSync('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', '--prefer-offline'], { cwd: consumer, encoding: 'utf8' });
    expect({ status: installed.status, output: installed.status === 0 ? '' : `${installed.stdout}\n${installed.stderr}` }).toEqual({ status: 0, output: '' });
    writeFileSync(path.join(consumer, 'tsconfig.json'), `${JSON.stringify({
      compilerOptions: { target: 'ES2022', module: 'commonjs', moduleResolution: 'node10', strict: true, skipLibCheck: true, noEmit: true, types: [] },
      files: ['app.ts'],
    }, null, 2)}\n`);
    writeFileSync(path.join(consumer, 'app.ts'), [
      "import { Analyzer } from '@djodjonx/neosyringe-core/analyzer';",
      "import { serializeGraph } from '@djodjonx/neosyringe-ui/serialize';",
      'export const surface = [Analyzer, serializeGraph];',
      '',
    ].join('\n'));
    const tsc = spawnSync(path.join(consumer, 'node_modules/.bin/tsc'), ['--noEmit', '-p', consumer], { cwd: consumer, encoding: 'utf8' });
    expect({ status: tsc.status, output: tsc.stdout }).toEqual({ status: 0, output: '' });
  }, TEST_TIMEOUT);
});
