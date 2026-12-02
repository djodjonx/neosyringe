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

describe('typescript range claims', () => {
  it('README badge, Getting Started note, four peer ranges and SUPPORTED_TYPESCRIPT name one range', () => {
    const range = SUPPORTED_TYPESCRIPT;
    const majorMinor = range.replace(/^[^\d]*/, '').split('.').slice(0, 2).join('.');
    const peers = [
      'packages/core/package.json',
      'packages/unplugin/package.json',
      'packages/cli/package.json',
      'packages/lsp/package.json',
    ].map(peerTypeScript);

    expect(range).toBe('~5.9.3');
    expect(read('README.md')).toContain(`TypeScript-${majorMinor}-blue`);
    expect(read('docs/guide/getting-started.md')).toContain(`typescript\` \`${range}\``);
    expect(read('docs/guide/getting-started.md')).toContain('NEO_TYPESCRIPT_UNSUPPORTED');
    expect(peers).toEqual([range, range, range, range]);
  });

  it('the ts-patch command is pinned to @3 and the peer is >=3.0.0 <4.0.0', () => {
    expect(read('README.md')).toContain('pnpm add -D ts-patch@3 @djodjonx/neosyringe-plugin');
    expect(read('docs/guide/getting-started.md')).toContain('pnpm add -D ts-patch@3 @djodjonx/neosyringe-plugin');
    const plugin = JSON.parse(read('packages/unplugin/package.json')) as { peerDependencies?: { 'ts-patch'?: string } };
    expect(plugin.peerDependencies?.['ts-patch']).toBe('>=3.0.0 <4.0.0');
  });
});
