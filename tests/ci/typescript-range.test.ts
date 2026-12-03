import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SUPPORTED_TYPESCRIPT } from '../../packages/core/src/typescriptSupport';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function read(file: string): string {
  return readFileSync(path.join(root, file), 'utf8');
}

function peerTypeScript(file: string): string {
  const json = JSON.parse(read(file)) as { peerDependencies?: { typescript?: string } };
  return json.peerDependencies?.typescript ?? '';
}

/** `~5.9.3 || ~6.0.3` becomes the shields label `TypeScript-5.9%20%7C%206.0-blue`. */
function badgeFor(range: string): string {
  const parts = range.split('||').map((part) => part.trim().replace(/^[^\d]*/, '').split('.').slice(0, 2).join('.'));
  return `TypeScript-${parts.join('%20%7C%20')}-blue`;
}

describe('typescript range claims', () => {
  it('README badge, Getting Started note, four peer ranges and SUPPORTED_TYPESCRIPT name one range', () => {
    const range = SUPPORTED_TYPESCRIPT;
    const peers = [
      'packages/core/package.json',
      'packages/unplugin/package.json',
      'packages/cli/package.json',
      'packages/lsp/package.json',
    ].map(peerTypeScript);

    expect(range).toBe('~5.9.3 || ~6.0.3');
    expect(read('README.md')).toContain(badgeFor(range));
    expect(read('docs/guide/getting-started.md')).toContain(`typescript\` \`${range}\``);
    expect(read('docs/guide/getting-started.md')).toContain('NEO_TYPESCRIPT_UNSUPPORTED');
    expect(peers).toEqual([range, range, range, range]);
  });

  it('the NEO_TYPESCRIPT_UNSUPPORTED row of the error reference names SUPPORTED_TYPESCRIPT', () => {
    const row = read('docs/api/errors.md').split('\n').find((line) => line.startsWith('| `NEO_TYPESCRIPT_UNSUPPORTED` |')) ?? '';
    // A pipe inside a table cell is written `\|`, or it splits the cell.
    expect(row).toContain(`is outside \`${SUPPORTED_TYPESCRIPT.replaceAll('|', '\\|')}\``);
  });

  it('the ts-patch peer is >=3.0.0 <5.0.0 and the guide pairs ts-patch@3 with 5.9 and ts-patch@4 with 6', () => {
    const plugin = JSON.parse(read('packages/unplugin/package.json')) as { peerDependencies?: { 'ts-patch'?: string } };
    expect(plugin.peerDependencies?.['ts-patch']).toBe('>=3.0.0 <5.0.0');
    for (const page of ['README.md', 'docs/guide/getting-started.md']) {
      expect(read(page)).toContain('pnpm add -D ts-patch@3 @djodjonx/neosyringe-plugin');
      expect(read(page)).toContain('pnpm add -D ts-patch@4 @djodjonx/neosyringe-plugin');
    }
  });

  it('the compatibility page lists each version of SUPPORTED_TYPESCRIPT under Tested with jobs distribution and typescript-6', () => {
    const page = read('docs/release/compatibility.md');
    const start = page.indexOf('## Tested');
    const next = page.indexOf('\n## ', start + 1);
    const tested = page.slice(start, next);
    for (const version of SUPPORTED_TYPESCRIPT.match(/\d+\.\d+\.\d+/g) ?? []) {
      expect(tested, version).toContain(version);
    }
    expect(tested).toContain('distribution');
    expect(tested).toContain('typescript-6');
  });
});
