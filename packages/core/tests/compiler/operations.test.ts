import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ProgramView } from '../../src/compiler';
import { FIXTURE_ROOT, openNative } from './open';
import { observe, OPERATIONS } from './observe';

type Owner = Record<string, unknown>;

/** The view with `syntax`, `semantics` and its own operations wrapped: each call is recorded under the name `OPERATIONS` uses. */
function recorded(view: ProgramView, calls: Set<string>): ProgramView {
  const wrap = (owner: object, prefix: string): object =>
    new Proxy(owner, {
      get(target, key) {
        const member: unknown = Reflect.get(target, key);
        if (typeof member !== 'function' || typeof key !== 'string') return member;
        return (...args: unknown[]): unknown => {
          calls.add(`${prefix}.${key}`);
          return Reflect.apply(member, target, args);
        };
      },
    });
  return new Proxy(view, {
    get(target, key) {
      if (key === 'syntax') return wrap(target.syntax, 'syntax');
      if (key === 'semantics') return wrap(target.semantics, 'semantics');
      return (wrap(target as unknown as Owner, 'view') as Owner)[key as string];
    },
  });
}

/** The pattern is built from pieces: this file does not match it. */
const SKIPPED = new RegExp(`\\.(${'sk' + 'ip'}|${'to' + 'do'})\\b|${'sk' + 'ip'}If`);

describe('compiler contract coverage', () => {
  it('every port operation is called on the native view', async () => {
    const native = await openNative();
    try {
      const calls = new Set<string>();
      const view = recorded(native.view, calls);
      observe(view, FIXTURE_ROOT);
      view.close();
      expect(OPERATIONS.filter((name) => !calls.has(name))).toEqual([]);
    } finally {
      native.close();
    }
    // No file of the contract suite skips a case, so every case above runs on every compiler of CI.
    const directory = import.meta.dirname;
    const files = readdirSync(directory, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
    expect(files.length).toBeGreaterThan(0);
    const skipping = files
      .map((entry) => path.join(entry.parentPath, entry.name))
      .filter((file) => SKIPPED.test(readFileSync(file, 'utf8')))
      .map((file) => path.relative(directory, file));
    expect(skipping).toEqual([]);
  });
});
