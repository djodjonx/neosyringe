import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const STABLE = '0.23.8';

function read(file: string): string {
  return readFileSync(path.join(root, file), 'utf8');
}

type Manifest = {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};

/** The `tsdown` range a manifest declares, or undefined when it names none. */
function tsdownRange(manifest: Manifest): string | undefined {
  return manifest.devDependencies?.tsdown ?? manifest.dependencies?.tsdown;
}

/** An exact release: three numbers, no `-` pre-release tag, no range operator. */
function isExactStable(range: string): boolean {
  return /^\d+\.\d+\.\d+$/.test(range);
}

function packageManifests(): Array<{ file: string; manifest: Manifest }> {
  return readdirSync(path.join(root, 'packages'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => `packages/${entry.name}/package.json`)
    .map((file) => ({ file, manifest: JSON.parse(read(file)) as Manifest }));
}

describe('tsdown stable', () => {
  it('the six manifests pin one exact stable tsdown version', () => {
    const ranges = packageManifests()
      .map(({ file, manifest }) => ({ file, range: tsdownRange(manifest) }))
      .filter((item): item is { file: string; range: string } => item.range !== undefined);

    expect(ranges.map((item) => item.file)).toEqual([
      'packages/cli/package.json',
      'packages/core/package.json',
      'packages/lsp/package.json',
      'packages/neosyringe/package.json',
      'packages/ui/package.json',
      'packages/unplugin/package.json',
    ]);
    expect(ranges.map((item) => item.range)).toEqual(ranges.map(() => STABLE));
  });

  it('the lockfile resolves tsdown to 0.23.8 only, in keys and importers', () => {
    const lock = read('pnpm-lock.yaml');

    const keys = [...lock.matchAll(/^ {2}(tsdown@[^(:\s]+)/gm)].map((match) => match[1]);
    expect(keys.length).toBeGreaterThan(0);
    expect(keys.every((key) => key === `tsdown@${STABLE}`)).toBe(true);

    const importers = [...lock.matchAll(/^ {6}tsdown:\n {8}specifier: (\S+)\n {8}version: (\S+)/gm)].map((match) => ({
      specifier: match[1],
      version: match[2],
    }));
    expect(importers).toHaveLength(6);
    for (const importer of importers) {
      expect(importer.specifier).toBe(STABLE);
      expect(importer.version.startsWith(STABLE)).toBe(true);
    }
    expect(lock).not.toContain('0.20.0-beta.3');
  });

  it('the range helper refuses 0.23.0-rc.1 and passes a manifest without tsdown', () => {
    expect(isExactStable('0.23.0-rc.1')).toBe(false);
    expect(isExactStable('0.20.0-beta.3')).toBe(false);
    expect(isExactStable('^0.23.8')).toBe(false);
    expect(isExactStable('0.23.8')).toBe(true);

    expect(tsdownRange({ devDependencies: { typescript: '^5.9.3' } })).toBeUndefined();
    const vscode = packageManifests().find(({ file }) => file === 'packages/vscode-extension/package.json');
    expect(vscode).toBeDefined();
    expect(tsdownRange(vscode!.manifest)).toBeUndefined();
  });

  it('the G15 page names the tsdown version of its figures', () => {
    const page = read('contributing/benchmarks/G15-light-loading.md');
    expect(page).toContain(`tsdown ${STABLE}`);
    expect(page).not.toContain('with the same `tsdown`');
  });

  it('the candidate changelog names the toTsDiagnostic parameter type', () => {
    const entry = read('contributing/release/candidate-changelog.md')
      .split('\n')
      .find((line) => line.startsWith('- ') && line.includes("typeof import('typescript')"));

    expect(entry).toBeDefined();
    expect(entry).toContain('`toTsDiagnostic`');
    // Plain text on purpose: tests/e2e/t20-docs-examples.test.ts counts the changelog lines that hold a backtick then `typeof`.
    expect(entry).not.toContain('`typeof');
    // Non-breaking: no [MG-nn] id, no migration row.
    expect(entry).not.toContain('**Breaking**');
    expect(entry).not.toMatch(/\[MG-\d+\]/);
  });
});
