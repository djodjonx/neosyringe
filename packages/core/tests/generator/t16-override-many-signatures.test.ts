import { beforeAll, describe, expect, it } from 'vitest';
import { build } from '../helpers/e17-build';
import { CELLS, label, sourceFor } from '../helpers/e16-build';
import { warmLibCache } from '../fastProgram';

/**
 * T16 on the text the generator writes: the public `override`, `overrideMany` and `resolveMany` of a generated container
 * (and of the context of a factory) take a token, never its string id. The ts-patch Program writes an interface or a
 * property token as a typed expression (`"id" as string & {...}`), so a string form would only accept a factory the
 * checker can no longer compare with the interface of its token.
 */

/** A string in the position of a token: a `token: string` parameter, a `| string` member of a token union. */
const STRING_TOKEN_FORM = /token: string|<unknown> \| string|extends string/;

describe('T16 the generated class has no string token form', () => {
  beforeAll(() => {
    warmLibCache();
  });

  const builds = CELLS.filter((candidate) => candidate.timing === 'sync').flatMap((cell) =>
    [true, false].map((testOverrides) => ({ cell, testOverrides, name: `${label(cell)} testOverrides=${String(testOverrides)}` })),
  );

  // One build per test: the eight in one test came too close to the time limit.
  it.each(builds)('T16-S1 override, overrideMany and resolveMany of a full container take a token, never a string, open and closed, both emitters: $name', ({ cell, testOverrides, name }) => {
    const built = build(sourceFor(cell), { emitter: cell.emitter, testOverrides });
    const code = built.generated.join('\n');
    expect(code, name).toContain('public overrideMany<');
    expect(code.match(STRING_TOKEN_FORM), name).toBeNull();
  });

  it('T16-S2 the context of a factory lists tokens with no string form', () => {
    const cell = CELLS[0];
    const source = sourceFor(cell).replace(
      "provider: () => { bump('buildC'); return { n: 3 }; } }",
      "provider: (ctx) => { ctx.resolveMany([]); bump('buildC'); return { n: 3 }; } }",
    );
    expect(source).not.toBe(sourceFor(cell));
    const built = build(source, { emitter: cell.emitter, testOverrides: true });
    const code = built.generated.join('\n');
    expect(code).toContain('resolveMany<const T');
    expect(code.match(STRING_TOKEN_FORM)).toBeNull();
  });
});
