import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT, goldenCases } from './helpers/golden-corpus';
import { GOLDEN_PARTS, goldenParts } from './helpers/golden-parts';

/** The 7.1.2 golden test is shared between several tests, one child each: every case is in one of them. */

const FILE = 'tests/e2e/plugin-on-ts71.test.ts';

/** The tests of the plugin file that are not the golden ones: `true` for those Windows skips. */
const OTHERS: readonly (readonly [name: string, posixOnly: boolean])[] = [
  ['the plugin selects typescript-native on 7.1.2', false],
  ['refuses a 7.2 pre-release', false],
  ['a Vite watch runs the transform on the changed file and its one importer', false],
  ['a Vite watch runs the transform on the changed file alone', false],
  ['a Vite watch runs the transform on the changed file and its two importers', false],
  ['the plugin gives DOM tokens the 5.9.3 ids on 7.1.2, augmented or not', false],
  ['the plugin reports a computed marker on 7.1.2 as on 5.9.3', false],
  ['a Rollup watch recovers from a killed compiler', true],
  ['a child that runs on Windows reports the files seen without counting processes', true],
  ['compiler processes live during and die after a build, a failed build and a watch close', true],
  ['compiler processes that end after close returns are waited for', true],
];

/** The test names vitest collects in a file, without running it: skipped tests are not listed. */
function listedIn(file: string): string[] {
  const vitest = path.join(path.dirname(createRequire(import.meta.url).resolve('vitest/package.json')), 'vitest.mjs');
  const run = spawnSync(process.execPath, [vitest, 'list', file, '--json'], { cwd: REPO_ROOT, encoding: 'utf8', timeout: 120_000 });
  if (run.status !== 0) throw new Error(`vitest list ${file} failed: ${run.stderr || String(run.error)}`);
  return (JSON.parse(run.stdout) as { name: string }[]).map((test) => test.name).sort();
}

describe('the parts of the golden corpus', () => {
  it('every golden case is in exactly one of the parts, none larger than its share', () => {
    const cases = goldenCases();
    const parts = goldenParts(cases);
    const share = Math.ceil(cases.length / 4);
    expect({
      parts: parts.length,
      cases: parts.flat().map((golden) => golden.name).sort(),
      emptyOrTooLarge: parts.map((part) => part.length).filter((size) => size === 0 || size > share),
    }).toEqual({ parts: 4, cases: cases.map((golden) => golden.name).sort(), emptyOrTooLarge: [] });
    expect(GOLDEN_PARTS).toBe(4);
  });

  it('a golden part that would be empty throws', () => {
    const cases = goldenCases();
    for (const count of [0, 3]) expect(() => goldenParts(cases.slice(0, count)), `${count} cases`).toThrow(/empty/);
    for (const count of [4, 5]) expect(() => goldenParts(cases.slice(0, count)), `${count} cases`).not.toThrow();
  });

  it('the plugin file lists one golden test per part', () => {
    const others = OTHERS.filter(([, posixOnly]) => !(posixOnly && process.platform === 'win32')).map(([name]) => name);
    const golden = [1, 2, 3, 4].map((part) => `plugin output, map and diagnostics of golden part ${part} of 4 equal the stored files on 7.1.2`);
    expect(listedIn(FILE)).toEqual([...others, ...golden].map((name) => `the plugin on TypeScript 7.1.2 > ${name}`).sort());
  }, 180_000);
});
