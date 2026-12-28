import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

/** The bench of a dev rebuild (#597): its command, its page, and what it makes of the samples of two plugin copies. No server runs. */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const lib = path.join(root, 'tests/bench/lib/dev-rebuild.mjs');
const page = path.join(root, 'contributing/benchmarks/dev-rebuild.md');

interface Copy {
  name: string;
  dir: string;
}

interface Sample {
  ms: number[];
  cpuMs: number[];
  load: number;
}

interface Row {
  shape: string;
  copy: string;
  ms: number;
  cpuMs: number;
  load: number;
}

interface Bench {
  compare(options: { copies: Copy[]; runs: number; run: (copy: Copy, shape: string) => Promise<Sample> }): Promise<Row[]>;
  report(rows: Row[]): string;
}

describe('the bench of a dev rebuild', () => {
  it('the bench has its command and page, alternates copies, prints medians, CPU and load', async () => {
    const { scripts } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
    expect(scripts['bench:dev-rebuild']).toBe('node tests/bench/dev-rebuild.mjs');
    expect(existsSync(page), 'contributing/benchmarks/dev-rebuild.md exists').toBe(true);
    expect(readFileSync(page, 'utf8')).toContain('pnpm bench:dev-rebuild');

    const bench = (await import(pathToFileURL(lib).href)) as Bench;
    const order: string[] = [];
    const rows = await bench.compare({
      copies: [{ name: 'base', dir: '/base' }, { name: 'next', dir: '/next' }],
      runs: 3,
      // The samples of the run number `n` of a copy: 100n, 100n + 2 ms, and so on. `next` takes 10 ms more.
      run: (copy, shape) => {
        order.push(`${shape} ${copy.name}`);
        const n = order.filter((entry) => entry === `${shape} ${copy.name}`).length;
        const more = copy.name === 'next' ? 10 : 0;
        return Promise.resolve({ ms: [100 * n + more, 100 * n + 2 + more], cpuMs: [200 * n + more, 200 * n + 4 + more], load: n + 0.5 });
      },
    });

    const alternated = (shape: string): string[] => Array.from({ length: 3 }, () => [`${shape} base`, `${shape} next`]).flat();
    expect(order).toEqual([...alternated('token-calls'), ...alternated('no-token-calls')]);
    // The median of 100, 102, 200, 202, 300, 302 is 201, and of the CPU times 402.
    expect(rows).toEqual(['token-calls', 'no-token-calls'].flatMap((shape) => [
      { shape, copy: 'base', ms: 201, cpuMs: 402, load: 2.5 },
      { shape, copy: 'next', ms: 211, cpuMs: 412, load: 2.5 },
    ]));
    expect(bench.report(rows).split('\n')).toEqual([
      '| shape | copy | median ms | median CPU ms | load average | ms vs base | CPU vs base |',
      '| --- | --- | --- | --- | --- | --- | --- |',
      '| token-calls | base | 201 | 402 | 2.5 | | |',
      '| token-calls | next | 211 | 412 | 2.5 | +5.0 % | +2.5 % |',
      '| no-token-calls | base | 201 | 402 | 2.5 | | |',
      '| no-token-calls | next | 211 | 412 | 2.5 | +5.0 % | +2.5 % |',
    ]);
  });
});
