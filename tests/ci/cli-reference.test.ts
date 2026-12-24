import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The doctor sample of the CLI reference shows versions that were published together. The changelogs say which:
// never `package.json`, which moves at each release while the sample stays true.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function read(file: string): string {
  return readFileSync(path.join(root, file), 'utf8');
}

/** npm name of each package, and its folder under `packages/`. */
function folders(): Map<string, string> {
  return new Map(
    readdirSync(path.join(root, 'packages'))
      .filter((folder) => existsSync(path.join(root, 'packages', folder, 'package.json')))
      .map((folder) => [(JSON.parse(read(`packages/${folder}/package.json`)) as { name: string }).name, folder]),
  );
}

/** The changelog section of `version` of the package `name`, or an empty string when there is none. */
function releaseOf(name: string, version: string): string {
  const folder = folders().get(name);
  if (folder === undefined) return '';
  const sections = read(`packages/${folder}/CHANGELOG.md`).split(/^(?=## )/m);
  return sections.find((section) => section.startsWith(`## [${version}]`)) ?? '';
}

/** The version that `section` says `dependency` was bumped to. */
function bumpedTo(section: string, dependency: string): string | undefined {
  return new RegExp(`^\\s*\\* ${dependency} bumped to (\\S+)$`, 'm').exec(section)?.[1];
}

describe('the samples of the CLI reference', () => {
  it('the doctor sample shows versions published together', () => {
    const sample = [...read('docs/api/cli.md').matchAll(/```text\n([\s\S]*?)```/g)]
      .map((match) => match[1] ?? '')
      .find((block) => block.startsWith('NeoSyringe doctor\n')) ?? '';
    const line = sample.split('\n').find((row) => /^ok\s+neosyringe-packages: /.test(row)) ?? '';
    const [listed = '', needed = ''] = line.split('. Read from the real path of each package: ');
    const shown = new Map([...listed.matchAll(/(@djodjonx\/[\w-]+)@(\d+\.\d+\.\d+)/g)].map((match) => [match[1] ?? '', match[2] ?? '']));
    const needs = [...needed.matchAll(/(@djodjonx\/[\w-]+) needs (@djodjonx\/[\w-]+) (\d+\.\d+\.\d+), resolved (\d+\.\d+\.\d+)/g)];
    expect([...shown.keys()]).toEqual(expect.arrayContaining(['@djodjonx/neosyringe', '@djodjonx/neosyringe-plugin']));
    expect(needs.length, 'needs clauses').toBeGreaterThan(0);

    const problems: string[] = [];
    for (const [name, version] of shown) {
      if (releaseOf(name, version) === '') problems.push(`${name}@${version}: no such release`);
    }
    for (const [, from = '', dependency = '', wanted = '', resolved = ''] of needs) {
      const published = bumpedTo(releaseOf(from, shown.get(from) ?? ''), dependency);
      if (published !== wanted) problems.push(`${from} needs ${dependency} ${wanted}, the changelog of the release shown says ${published ?? 'nothing'}`);
      if (resolved !== wanted) problems.push(`${dependency}: resolved ${resolved}, not ${wanted}`);
    }
    // The runtime is a peer of the plugin: no `needs` clause names it, the release of the plugin does.
    const plugin = '@djodjonx/neosyringe-plugin';
    const runtime = bumpedTo(releaseOf(plugin, shown.get(plugin) ?? ''), '@djodjonx/neosyringe');
    if (shown.get('@djodjonx/neosyringe') !== runtime) {
      problems.push(`@djodjonx/neosyringe@${shown.get('@djodjonx/neosyringe')}: the plugin shown was released with ${runtime ?? 'nothing'}`);
    }
    expect(problems).toEqual([]);
  });
});
