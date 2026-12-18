import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { type ArchitectureReport, measure } from '../../scripts/ci/lib/architecture.mjs';

// Issue #319. The root of an analysis is an argument (`AnalysisContext`), never a global. The architecture ratchet counts
// the members of `TSContext` that read or set a root; the count is 0 and `TSContext.ts` holds the compiler handle only.

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SLOW = 180_000;

describe('analysis context', () => {
  it('measure finds no ambient root read and no AsyncLocalStorage', { timeout: SLOW }, () => {
    const measured = measure(repo);
    expect(measured.ambientRootReads).toBe(0);

    const text = readFileSync(path.join(repo, 'packages/core/src/TSContext.ts'), 'utf8');
    expect(text).not.toContain('AsyncLocalStorage');
    expect(text).not.toContain('async_hooks');
    for (const member of ['projectRoot', 'knownProjectRoot', 'runWithProjectRoot']) expect(text).not.toContain(member);
  });

  it('the stored baseline counts no ambient root read', () => {
    const baseline = JSON.parse(readFileSync(path.join(repo, 'architecture/baseline.json'), 'utf8')) as ArchitectureReport;
    expect(baseline.ambientRootReads).toBe(0);
  });
});
