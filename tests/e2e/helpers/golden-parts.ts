/** How many tests the golden cases of `plugin-on-ts71.test.ts` are shared between. */
export const GOLDEN_PARTS = 4;

export function goldenParts<T>(cases: readonly T[]): T[][] {
  return [[...cases]];
}
