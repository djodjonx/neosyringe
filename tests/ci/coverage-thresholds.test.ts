import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The coverage gates of the seven packages sit just under the coverage measured on main@1f488b7 (CI run 48525327047,
// `All files` rows), so a drop fails the package. The maintainer approved raising them on 2026-12-06.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

interface Thresholds {
  readonly statements: number;
  readonly branches: number;
  readonly functions: number;
  readonly lines: number;
}

function configText(pkg: string): string {
  return readFileSync(path.join(root, 'packages', pkg, 'vitest.config.ts'), 'utf8');
}

/** The four numbers of the `thresholds` block, read from the source of the config. */
function thresholdsOf(pkg: string): Thresholds {
  const block = /thresholds:\s*\{([\s\S]*?)\}/.exec(configText(pkg));
  if (block === null) throw new Error(`packages/${pkg}/vitest.config.ts has no thresholds block`);
  const read = (metric: string): number => {
    const found = new RegExp(`^\\s*${metric}:\\s*(\\d+(?:\\.\\d+)?),`, 'm').exec(block[1]);
    if (found === null) throw new Error(`packages/${pkg}/vitest.config.ts has no ${metric} threshold`);
    return Number(found[1]);
  };
  return { statements: read('statements'), branches: read('branches'), functions: read('functions'), lines: read('lines') };
}

const UNPLUGIN_HEADER = [
  "import { fileURLToPath } from 'node:url';",
  "import { defineConfig } from 'vitest/config';",
  '',
  'export default defineConfig({',
  '  resolve: {',
  '    alias: {',
  '      // The plugin reads the light UI entry from its source, so the suite needs no fresh UI build.',
  "      '@djodjonx/neosyringe-ui/serialize': fileURLToPath(new URL('../ui/src/serialize.ts', import.meta.url)),",
  '    },',
  '  },',
  '  test: {',
  '    globals: true,',
  "    environment: 'node',",
];

describe('coverage thresholds of the packages', () => {
  it('core holds its measured coverage floor', () => {
    expect(thresholdsOf('core')).toEqual({ statements: 88, branches: 82, functions: 91, lines: 91 });
  });

  it('unplugin holds its measured coverage floor and its alias header', () => {
    expect(thresholdsOf('unplugin')).toEqual({ statements: 92, branches: 84, functions: 96, lines: 94 });
    // contributing/benchmarks/G15-light-loading.md cites the alias at line 8 of this file.
    expect(configText('unplugin').split('\n').slice(0, 13)).toEqual(UNPLUGIN_HEADER);
  });

  it('cli holds its measured coverage floor', () => {
    expect(thresholdsOf('cli')).toEqual({ statements: 54, branches: 54, functions: 66, lines: 53 });
  });

  it('neosyringe holds its measured coverage floor', () => {
    expect(thresholdsOf('neosyringe')).toEqual({ statements: 55, branches: 50, functions: 42, lines: 50 });
  });

  it('lsp, ui and vscode-extension hold their measured coverage floor', () => {
    expect(thresholdsOf('lsp')).toEqual({ statements: 96, branches: 89, functions: 95, lines: 98 });
    expect(thresholdsOf('ui')).toEqual({ statements: 92, branches: 95, functions: 96, lines: 91 });
    expect(thresholdsOf('vscode-extension')).toEqual({ statements: 94, branches: 88, functions: 90, lines: 94 });
  });

  it('cli comment says the CLI is measured in-process only', () => {
    const text = configText('cli');
    expect(text).not.toContain('Thresholds remain at 0');
    expect(text).toMatch(/measured in-process only/);
    expect(text).toContain('src/index.ts');
    expect(text).toMatch(/not counted/);
  });
});
