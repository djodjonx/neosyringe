import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The numbers below are FLOORS, recorded from the coverage measured on main@1f488b7 (CI run 48525327047, `All files`
// rows). A threshold in a `packages/<pkg>/vitest.config.ts` may go up, never down: raise it there, this file needs no
// edit. A lower value, a missing metric or a missing `thresholds` block fails the package.

// Acceptance line -> test (`describe::test`):
// A1 coverage thresholds of the packages::every package holds its coverage floor
// A2 coverage thresholds of the packages::a raised threshold passes
// A3 coverage thresholds of the packages::a lowered threshold fails and names the package and the metric
// A4 coverage thresholds of the packages::a missing metric or a missing thresholds block fails
// A5 coverage thresholds of the packages::unplugin config holds the serialize alias on line 8
// A6 coverage thresholds of the packages::a reworded cli comment still passes

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

type Metric = 'statements' | 'branches' | 'functions' | 'lines';
type Thresholds = Record<Metric, number>;

const METRICS: readonly Metric[] = ['statements', 'branches', 'functions', 'lines'];

const FLOORS: Readonly<Record<string, Thresholds>> = {
  core: { statements: 88, branches: 82, functions: 91, lines: 91 },
  unplugin: { statements: 92, branches: 84, functions: 96, lines: 94 },
  cli: { statements: 54, branches: 54, functions: 66, lines: 53 },
  neosyringe: { statements: 55, branches: 50, functions: 42, lines: 50 },
  lsp: { statements: 96, branches: 89, functions: 95, lines: 98 },
  ui: { statements: 92, branches: 95, functions: 96, lines: 91 },
  'vscode-extension': { statements: 94, branches: 88, functions: 90, lines: 94 },
};

function configText(pkg: string): string {
  return readFileSync(path.join(root, 'packages', pkg, 'vitest.config.ts'), 'utf8');
}

/** A config source for `pkg` at its floors, with some numbers replaced: an in-memory copy, independent of the real file. */
function configOf(pkg: string, override: Partial<Thresholds>): string {
  const numbers = { ...FLOORS[pkg], ...override };
  const lines = METRICS.map((metric) => `        ${metric}: ${numbers[metric]},`).join('\n');
  return `export default { test: { coverage: {\n      thresholds: {\n${lines}\n      },\n    } } };\n`;
}

/**
 * Reads the four numbers of the `thresholds` block of a config source and returns them.
 * Throws a message naming the package (and the metric) when the block or a metric is missing, or a number is under its floor.
 */
function checkFloor(pkg: string, text: string): Thresholds {
  const where = `packages/${pkg}/vitest.config.ts`;
  const block = /thresholds:\s*\{([\s\S]*?)\}/.exec(text);
  if (block === null) throw new Error(`${where} has no thresholds block`);
  const measured = {} as Thresholds;
  for (const metric of METRICS) {
    const found = new RegExp(`^\\s*${metric}:\\s*(\\d+(?:\\.\\d+)?),`, 'm').exec(block[1]);
    if (found === null) throw new Error(`${where} has no ${metric} threshold`);
    measured[metric] = Number(found[1]);
    const floor = FLOORS[pkg][metric];
    if (measured[metric] < floor) {
      throw new Error(`${pkg}: ${metric} threshold ${measured[metric]} is under its floor ${floor} (${where})`);
    }
  }
  return measured;
}

describe('coverage thresholds of the packages', () => {
  it('every package holds its coverage floor', () => {
    for (const pkg of Object.keys(FLOORS)) {
      const measured = checkFloor(pkg, configText(pkg));
      for (const metric of METRICS) {
        expect(measured[metric], `${pkg} ${metric}`).toBeGreaterThanOrEqual(FLOORS[pkg][metric]);
      }
    }
  });

  it('a raised threshold passes', () => {
    const raised = configOf('core', { statements: 89 });
    expect(checkFloor('core', raised)).toEqual({ ...FLOORS.core, statements: 89 });
  });

  it('a lowered threshold fails and names the package and the metric', () => {
    const lowered = configOf('core', { statements: 87 });
    expect(() => checkFloor('core', lowered)).toThrow(/core: statements threshold 87 is under its floor 88/);
  });

  it('a missing metric or a missing thresholds block fails', () => {
    const noMetric = configOf('core', {}).replace(/^\s*functions:\s*\d+,\n/m, '');
    expect(() => checkFloor('core', noMetric)).toThrow(/packages\/core\/vitest\.config\.ts has no functions threshold/);
    const noBlock = configOf('core', {}).replace('thresholds:', 'limits:');
    expect(() => checkFloor('core', noBlock)).toThrow(/packages\/core\/vitest\.config\.ts has no thresholds block/);
  });

  it('unplugin config holds the serialize alias on line 8', () => {
    // contributing/benchmarks/G15-light-loading.md cites the alias at line 8 of this file.
    expect(configText('unplugin').split('\n')[7]).toContain("'@djodjonx/neosyringe-ui/serialize'");
  });

  it('a reworded cli comment still passes', () => {
    const original = configText('cli');
    const reworded = original.replace(/^(\s*)\/\/.*$/gm, '$1// reworded: any comment text is free.');
    expect(reworded).not.toBe(original);
    expect(checkFloor('cli', reworded)).toEqual(checkFloor('cli', original));
  });
});
