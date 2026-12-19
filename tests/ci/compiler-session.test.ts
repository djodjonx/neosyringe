import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { exportsOf } from '../../scripts/ci/lib/core-exports.mjs';
import { measure } from '../../scripts/ci/lib/architecture.mjs';
import { recordOf, stringsOf } from './helpers/json';

// Acceptance line -> test (`describe::test`):
// A1 compiler session::no typescript import
// A10 compiler session::session.ts lifetime reads
// A12 compiler session::session names exported
// A13 compiler session::bench watch row

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SLOW = 180_000;

describe('compiler session', () => {
  it('no typescript import', { timeout: SLOW }, () => {
    const report = measure(root);
    for (const file of ['projectSession.ts', 'analysisCache.ts', 'buildEndUsages.ts']) {
      expect(report.typescriptImports, file).not.toContain(`packages/unplugin/src/${file}`);
    }
    // The write of `TSContext.ts` in the language service plugin was one of the four.
    expect(report.globalCompilerReads).toBeLessThan(4);
    expect(report.layerViolations).toEqual([]);
    expect(report.unlayeredFiles).toEqual([
      'packages/core/src/TSContext.ts',
      'packages/core/src/resolveProjectConfig.ts',
      'packages/core/src/typescriptSupport.ts',
    ]);
  });

  it('session.ts lifetime reads', () => {
    const source = readFileSync(path.join(root, 'packages/unplugin/src/session.ts'), 'utf8');
    // The tsconfig is found and the disk is read through the compiler binding, not through the compiler module.
    expect(source).not.toContain('ts.findConfigFile');
    expect(source).not.toContain('ts.sys.readFile');
  });

  it('session names exported', () => {
    const stored = recordOf(readFileSync(path.join(root, 'scripts/ci/lib/core-exports.json'), 'utf8'), 'core-exports.json');
    const names = ['CompilerSession', 'CompilerSessionClosedError', 'SessionOptions', 'optionsFingerprint'];
    const exported = exportsOf(path.join(root, 'packages/core/src/TSContext.ts'));
    for (const name of names) {
      expect(exported, `${name} is exported by the context entry`).toContain(name);
      expect(stringsOf(stored['context']), `${name} is in the stored list`).toContain(name);
    }
  });

  it('bench watch row', { timeout: SLOW }, () => {
    const output = execFileSync('node', ['tests/bench/compile-cost.mjs'], {
      cwd: root,
      encoding: 'utf8',
      env: {
        ...process.env,
        NEOSYRINGE_BENCH_SIZES: '1',
        NEOSYRINGE_BENCH_REPS: '1',
        NEOSYRINGE_BENCH_TOOLS: 'unplugin',
        NEOSYRINGE_BENCH_SHAPES: 'linear',
        NEOSYRINGE_BENCH_PROFILES: 'full',
        NEOSYRINGE_BENCH_MODES: 'open',
      },
    });
    const rows = output.split('\n').filter((line) => !line.startsWith('#') && line.trim() !== '').map((line) => line.split('\t'));
    const watch = rows.find((fields) => fields[5] === 'watch_ms');
    expect(watch, 'a watch_ms row').toBeDefined();
    // Median, min and max are numbers. Their value is not asserted: the bench reports, it does not gate.
    for (const field of (watch ?? []).slice(6, 9)) expect(Number.isFinite(Number(field)), field).toBe(true);
    expect(JSON.parse((watch ?? [])[9] ?? 'null')).toBeInstanceOf(Array);
  });
});
