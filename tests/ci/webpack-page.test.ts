import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The errors of a resolve call are errors of the webpack or Rspack compilation: the callback `error` stays empty. A build
// script finds them on the stats, and the page of the site has to say so.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const page = path.join(root, 'docs/guide/setup/webpack.md');

// The `ts-loader` major that builds with each TypeScript minor the plugin supports (#640).
const TS_LOADER_MAJOR: Record<string, number> = { '5.9': 9, '6.0': 9, '7.1': 10 };

describe('the webpack page', () => {
  it('the webpack page names stats.hasErrors()', () => {
    expect(readFileSync(page, 'utf8')).toContain('stats.hasErrors()');
  });

  it('the webpack page ties each TypeScript minor to its ts-loader major', () => {
    const manifest = JSON.parse(readFileSync(path.join(root, 'packages/unplugin/package.json'), 'utf8')) as {
      peerDependencies: { typescript: string };
    };
    const minors = manifest.peerDependencies.typescript.split('||').map((range) => /\d+\.\d+/.exec(range)?.[0] ?? range);
    const lines = readFileSync(page, 'utf8').split('\n');
    // The majors of the install commands on the lines that name the minor.
    const majorsOf = (minor: string): number[] =>
      lines
        .filter((line) => new RegExp(`(?<![\\d.@])${minor.replace('.', '\\.')}(?!\\.?\\d)`).test(line))
        .flatMap((line) => [...line.matchAll(/npm install -D ts-loader@(\d+)/g)].map((match) => Number(match[1])));

    expect(minors.filter((minor) => !(minor in TS_LOADER_MAJOR)), 'each supported minor has an expected major').toEqual([]);
    expect(Object.fromEntries(minors.map((minor) => [minor, majorsOf(minor)]))).toEqual(
      Object.fromEntries(minors.map((minor) => [minor, [TS_LOADER_MAJOR[minor]]])),
    );
    expect(lines.join('\n')).toContain('`transpileOnly: true`');
  });
});
