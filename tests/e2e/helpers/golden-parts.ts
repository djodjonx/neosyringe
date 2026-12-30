/** How many tests the golden cases of `plugin-on-ts71.test.ts` are shared between: one child each, so none runs long. */
export const GOLDEN_PARTS = 4;

/** Every case in exactly one part, dealt in turn: no part is more than one case longer than another. */
export function goldenParts<T>(cases: readonly T[]): T[][] {
  const parts = Array.from({ length: GOLDEN_PARTS }, (_, part) => cases.filter((_case, index) => index % GOLDEN_PARTS === part));
  // A test of no case compares nothing and passes.
  if (parts.some((part) => part.length === 0)) throw new Error(`a golden part would be empty: ${cases.length} cases for ${GOLDEN_PARTS} parts`);
  return parts;
}
