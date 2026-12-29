import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

// The pages that say which file is the project of a build say the rule of a Deno project too, with its flag.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** The lines of a page that hold `marker`, or the section under it, as one text. */
function sectionOf(file: string, marker: string): string {
  const lines = readFileSync(path.join(root, file), 'utf8').split('\n');
  const start = lines.findIndex((line) => line.startsWith(marker));
  expect(start, `${file}: ${marker}`).toBeGreaterThanOrEqual(0);
  if (!marker.startsWith('#')) return lines[start] ?? '';
  const level = /^#+/.exec(marker)?.[0] ?? '#';
  const end = lines.findIndex((line, index) => index > start && line.startsWith(`${level} `));
  return lines.slice(start, end === -1 ? undefined : end).join('\n');
}

const PAGES: ReadonlyArray<readonly [file: string, marker: string, words: readonly string[]]> = [
  ['docs/api/compatibility.md', '| Deno |', ['deno.json', '--allow-run=deno', '2.8.3']],
  ['docs/api/plugin-options.md', '## `project`', ['tsconfig.json', 'deno.json', '--allow-run=deno']],
  ['docs/api/cli.md', '| `-p, --project <path>` |', ['deno.json', 'deno.jsonc']],
  ['docs/api/errors.md', '## NEO_TOKEN_UNSUPPORTED', ['unresolved-import', 'deno.json', 'https:']],
  ['docs/guide/installation.md', '## A tsconfig.json', ['deno.json', 'deno.jsonc', '--allow-run=deno', 'TypeScript 7.1']],
  ['packages/unplugin/README.md', '## Deno and Node', ['deno.json', '--allow-run=deno']],
];

it('deno rule', () => {
  const missing = PAGES.flatMap(([file, marker, words]) => {
    const text = sectionOf(file, marker);
    return words.filter((word) => !text.includes(word)).map((word) => `${file}: ${word}`);
  });

  expect(missing).toEqual([]);
});

/** The `## Limits` of the Deno setup page, each line of prose as written. */
const limits = (): string => sectionOf('docs/guide/setup/deno.md', '## Limits');

it('deno build bundles npm only', () => {
  expect(limits()).toContain('The build bundles npm packages only.');
});

it('deno limit of a new release', () => {
  expect(limits()).toContain('For 24 hours after a release, the install gives the previous version: wait a day, or set `"minimumDependencyAge": "0"` in `deno.json` and run `deno install`.');
  expect(readFileSync(path.join(root, 'docs/guide/setup/deno.md'), 'utf8'), 'no exclude list').not.toContain('exclude');
});

it('doctor table, Deno without node_modules', () => {
  const doctor = sectionOf('docs/api/cli.md', '## `neosyringe-check doctor`').split('\n');
  const missing = ['typescript', 'neosyringe-packages'].flatMap((check) => {
    const row = doctor.find((line) => line.startsWith(`| \`${check}\` |`)) ?? '';
    return ['deno.json', 'node_modules', 'deno.lock'].filter((word) => !row.includes(word)).map((word) => `${check}: ${word}`);
  });

  expect(missing).toEqual([]);
});
