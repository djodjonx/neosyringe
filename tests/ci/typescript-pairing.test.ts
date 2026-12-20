import { describe, expect, it } from 'vitest';
import { SUPPORTED_TYPESCRIPT } from '../../packages/core/src/typescriptSupport';
import * as pairing from '../../scripts/ci/lib/typescript-pairing.mjs';
import { PAIRINGS, tsPatchMajorFor } from '../../scripts/ci/lib/typescript-pairing.mjs';

/** The line of the pairing table that holds an exact version, or `undefined`. */
const supportedLine = Reflect.get(pairing, 'supportedLine') as (version: string) => string | undefined;

describe('typescript and ts-patch pairing', () => {
  it('ts-patch 3 pairs with 5.9.3, ts-patch 4 with 6.0.3, none outside the range', () => {
    expect(tsPatchMajorFor('5.9.3')).toBe(3);
    expect(tsPatchMajorFor('6.0.3')).toBe(4);
    expect(tsPatchMajorFor('5.9.2')).toBeUndefined();
    expect(tsPatchMajorFor('6.1.0')).toBeUndefined();
    expect(tsPatchMajorFor('7.0.2')).toBeUndefined();
  });

  it('the pairing lines join into SUPPORTED_TYPESCRIPT', () => {
    expect(PAIRINGS.map((pairing) => pairing.typescript).join(' || ')).toBe(SUPPORTED_TYPESCRIPT);
  });

  it('~7.1.2 has no ts-patch major', () => {
    expect(PAIRINGS.map((pairing) => pairing.typescript)).toContain('~7.1.2');
    // `tsc` 7 is native and loads no ts-patch transformer: the line is supported and takes no ts-patch.
    expect(tsPatchMajorFor('7.1.2')).toBeUndefined();
    expect(tsPatchMajorFor('7.1.3')).toBeUndefined();
    expect(supportedLine('7.1.2')).toBe('~7.1.2');
    expect(supportedLine('7.1.9')).toBe('~7.1.2');
    expect(supportedLine('6.0.3')).toBe('~6.0.3');
    expect(supportedLine('7.1.1')).toBeUndefined();
    expect(supportedLine('7.0.2')).toBeUndefined();
    expect(supportedLine('7.2.0')).toBeUndefined();
  });
});
