import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { placeArchives } from './helpers/archives';
import { isRecord, recordOf, stringField } from './helpers/json';

// A5, A6: the plugin peers the runtime. `workspace:^` in the source manifest, `^<runtime version>` in the archive.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const RUNTIME = '@djodjonx/neosyringe';
/** The runtime name alone: not `-core`, `-ui`, `-plugin`, nor a file name. */
const NAMES_RUNTIME = /@djodjonx\/neosyringe(?![-\w])/;
// Each test packs packages and runs npm installs against the registry: slower than the default 5 s.
const TEST_TIMEOUT = 300_000;

const scratches: string[] = [];

function scratch(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'plugin-peer-'));
  scratches.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of scratches.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function manifestOf(archive: string): Record<string, unknown> {
  const ran = spawnSync('tar', ['-xzOf', archive, 'package/package.json'], { encoding: 'utf8' });
  if (ran.status !== 0) throw new Error(`cannot read the manifest of ${archive}\n${ran.stderr}`);
  return recordOf(ran.stdout, archive);
}

/** The archives of the pack by package name. */
function pack(names: readonly string[]): Record<string, string> {
  const dir = scratch();
  placeArchives(dir, undefined, root, names);
  const byName: Record<string, string> = {};
  for (const file of readdirSync(dir)) {
    const archive = path.join(dir, file);
    byName[stringField(manifestOf(archive), 'name')] = archive;
  }
  return byName;
}

/** `npm install` with the defaults (no legacy-peer-deps, no force) of `dependencies`; its whole output. */
function install(dependencies: Record<string, string>): { status: number | null; output: string } {
  const dir = scratch();
  writeFileSync(path.join(dir, 'package.json'), `${JSON.stringify({ name: 'peer-consumer', private: true, dependencies }, null, 2)}\n`);
  const ran = spawnSync('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', '--prefer-offline'], { cwd: dir, encoding: 'utf8' });
  return { status: ran.status, output: `${ran.stdout}\n${ran.stderr}` };
}

describe('plugin peer', () => {
  it('packed plugin manifest peers the runtime as the caret of its version', () => {
    const archives = pack(['unplugin', 'neosyringe']);
    const runtime = stringField(manifestOf(archives[RUNTIME]!), 'version');
    const peers = manifestOf(archives['@djodjonx/neosyringe-plugin']!).peerDependencies;
    expect(isRecord(peers) ? peers[RUNTIME] : undefined).toBe(`^${runtime}`);
  }, TEST_TIMEOUT);

  it('plugin next to runtime 0.1.0 names the runtime, next to the pack runtime it does not', () => {
    const archives = pack(['unplugin', 'core', 'ui', 'neosyringe']);
    const spec = (name: string): string => `file:${archives[name]!}`;
    const pluginSet = {
      '@djodjonx/neosyringe-plugin': spec('@djodjonx/neosyringe-plugin'),
      '@djodjonx/neosyringe-core': spec('@djodjonx/neosyringe-core'),
      '@djodjonx/neosyringe-ui': spec('@djodjonx/neosyringe-ui'),
      typescript: '5.9.3',
    };
    const old = install({ ...pluginSet, [RUNTIME]: '0.1.0' });
    expect(old.output).toMatch(NAMES_RUNTIME);
    const same = install({ ...pluginSet, [RUNTIME]: spec(RUNTIME) });
    expect({ status: same.status, names: NAMES_RUNTIME.test(same.output) }).toEqual({ status: 0, names: false });
  }, TEST_TIMEOUT);
});
