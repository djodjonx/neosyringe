import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const doc = readFileSync(path.join(root, 'contributing/release/production-support.md'), 'utf8');
const scaleTests = readFileSync(path.join(root, 'tests/ci/consumer-types-scale.test.ts'), 'utf8');

/** Every backticked `consumer-types-scale.test.ts::<name>` of the guide. */
function citedNames(): string[] {
  return [...doc.matchAll(/`consumer-types-scale\.test\.ts::([^`]+)`/g)].map((match) => match[1]!);
}

describe('production support guide', () => {
  it('P1 the test names cited by production-support.md exist in consumer-types-scale.test.ts', () => {
    const names = citedNames();
    expect(names.length).toBeGreaterThan(0);
    expect(names.some((name) => name.startsWith('D2 '))).toBe(true);
    expect(names.some((name) => name.startsWith('D3 '))).toBe(true);
    const declared = new Set([...scaleTests.matchAll(/\bit\('([^']+)'/g)].map((match) => match[1]!));
    for (const name of names) expect(declared.has(name), name).toBe(true);
  });
});
