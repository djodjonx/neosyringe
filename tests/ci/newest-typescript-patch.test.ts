import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** The resolver of the weekly job. A missing script fails on an assertion, not on the import. */
async function resolver(): Promise<{ newestPatch(versions: readonly string[]): string }> {
  const script = path.join(root, 'scripts/ci/newest-typescript-patch.mjs');
  expect(existsSync(script), 'scripts/ci/newest-typescript-patch.mjs exists').toBe(true);
  return (await import(/* @vite-ignore */ pathToFileURL(script).href)) as { newestPatch(versions: readonly string[]): string };
}

const filesOf = (folder: string, keep: (name: string) => boolean): string[] =>
  readdirSync(path.join(root, folder), { recursive: true, encoding: 'utf8' }).filter(keep).map((name) => `${folder}/${name}`);

/** A literal that stands for the installed patch: a quoted `7.1.x` alone, outside a comment. A title or a comment may name one. */
const PINNED = /(['"`])7\.1\.\d+\1/;
const COMMENT = /^\s*(\/\/|\/?\*)/;

describe('the newest TypeScript 7.1 patch', () => {
  it('newest stable 7.1 patch', async () => {
    const { newestPatch } = await resolver();
    const published = ['6.0.3', '7.0.2', '7.1.2', '7.1.10', '7.1.9', '7.1.11-beta', '7.1.12-dev.20261217.1', '7.2.0', '8.1.20'];
    expect(newestPatch(published), 'pre-releases and other lines are ignored, 7.1.10 is above 7.1.9').toBe('7.1.10');
    expect(() => newestPatch(['7.1.0-beta', '7.2.0']), 'no stable 7.1 at all').toThrow(/no stable TypeScript 7\.1/);
    expect(() => newestPatch([]), 'an empty list').toThrow(/no stable TypeScript 7\.1/);
  });

  it('no installed patch', () => {
    const suites = [
      ...filesOf('packages/core/tests/compiler', (name) => name.endsWith('.ts')),
      ...filesOf('packages/core/tests/compilerSession', (name) => name.endsWith('.ts')),
      ...filesOf('tests/e2e/helpers', (name) => name.startsWith('plugin-')),
      'packages/cli/tests/cli-on-ts71.test.ts',
      'tests/e2e/plugin-on-ts71.test.ts',
    ];
    const pinned = suites.flatMap((file) => readFileSync(path.join(root, file), 'utf8')
      .split('\n')
      .flatMap((line, index) => (!COMMENT.test(line) && PINNED.test(line) ? [`${file}:${index + 1}`] : [])));
    expect(suites.length).toBeGreaterThan(4);
    expect(pinned, 'the suites read the installed version from the alias package').toEqual([]);
  });
});
