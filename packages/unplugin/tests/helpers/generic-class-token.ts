import { describe, expect, it } from 'vitest';
import { answerOf, checkOf, monorepo } from './check-and-run';

/** What the `genericClassToken*.test.ts` files share. Each of them releases `workspace` after each of its tests. */

export const SLOW = 60_000;

export const HEADER = `import { defineBuilderConfig, definePartialConfig, useInterface } from '@djodjonx/neosyringe';\n`;

/** What the check reports and what the bundle answers for one `src/main.ts`. */
export async function read(main: string): Promise<{ check: string[]; answer: unknown }> {
  const app = monorepo({ 'src/main.ts': `${HEADER}${main}` }, {});
  return { check: checkOf(app), answer: await answerOf(app, 'esbuild') };
}

/** The places a container reads a registration from, the one that overrides the others first. */
const PLACES = ['builder', 'partB', 'partA', 'parent'] as const;
type Place = (typeof PLACES)[number];

interface Registration {
  place: Place;
  scoped: boolean;
}

/** Every place of a first registration with every place of a second one, each `scoped` or not. */
const PAIRS: [string, Registration, Registration][] = PLACES.flatMap((first) => PLACES.flatMap((second) => [false, true].flatMap(
  (firstScoped) => [false, true].map((secondScoped): [string, Registration, Registration] => [
    `${first}${firstScoped ? ' scoped' : ''}, then ${second}${secondScoped ? ' scoped' : ''}`,
    { place: first, scoped: firstScoped },
    { place: second, scoped: secondScoped },
  ]),
)));

/** A child of a parent, over two partials: one registration of `A` under `tokenA`, one of `B` under `tokenB`, each at its place. */
function containerOfPair(a: Registration, tokenA: string, b: Registration, tokenB: string): string {
  const at: Record<Place, string[]> = { builder: [], partB: [], partA: [], parent: [] };
  at[a.place].push(`{ token: ${tokenA}, provider: A${a.scoped ? ', scoped: true' : ''} }`);
  at[b.place].push(`{ token: ${tokenB}, provider: B${b.scoped ? ', scoped: true' : ''} }`);
  return `class Box<T = number> { value?: T; tag = 'box' }
class A extends Box { override tag = 'a' }
class B extends Box { override tag = 'b' }
const parent = defineBuilderConfig({ name: 'Parent', injections: [${at.parent.join(', ')}] });
const partA = definePartialConfig({ injections: [${at.partA.join(', ')}] });
const partB = definePartialConfig({ injections: [${at.partB.join(', ')}] });
const container = defineBuilderConfig({ name: 'Child', useContainer: parent, extends: [partA, partB], injections: [${at.builder.join(', ')}] });
export const answer = container.resolve(${tokenA}).tag;
void useInterface;
`;
}

/** The pairs are shared between this many files: one file of all of them runs too long. */
export const PAIR_FILES = 4;

/** The tests of two registrations, on the pairs of file `file`, from 1 to `PAIR_FILES`. */
export function describePairs(file: number): void {
  const size = Math.ceil(PAIRS.length / PAIR_FILES);
  const pairs = PAIRS.slice((file - 1) * size, file * size);

  describe('two registrations of one generic class token, from every place a container reads', { timeout: SLOW }, () => {
    it.each(pairs)('the class and useInterface<Box>() are refused once, at a position: %s', async (_name, a, b) => {
      const { check, answer } = await read(containerOfPair(a, 'Box', b, 'useInterface<Box>()'));
      expect(check).toHaveLength(1);
      const [position] = /^src\/main\.ts:\d+:\d+ error NEO_DUPLICATE_PROVIDER/.exec(check[0] ?? '') ?? [`no position in ${check[0]}`];
      expect(check[0]).toContain(position);
      expect(answer).toMatch(/^error: Build failed with 1 error:/);
      expect(answer).toContain(position);
    });

    it.each(pairs.flatMap(([name, a, b]) => ['Box', 'useInterface<Box>()'].map((token) => [token, name, a, b] as const)))(
      'both written %s are an override, or a duplicate: %s',
      async (token, _name, a, b) => {
        const { check, answer } = await read(containerOfPair(a, token, b, token));
        const higher = PLACES.indexOf(a.place) < PLACES.indexOf(b.place) ? { ...a, tag: 'a' } : { ...b, tag: 'b' };
        if (a.place !== b.place && higher.scoped) {
          expect({ check, answer }).toEqual({ check: [], answer: higher.tag });
          return;
        }
        expect(answer).toMatch(/^error: Build failed with 1 error:[\s\S]*already registered/);
      },
    );
  });
}
