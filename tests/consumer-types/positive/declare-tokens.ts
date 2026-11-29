import { declareContainerTokens } from '@djodjonx/neosyringe';

class Listed {
  n = 1;
}

interface ByInterface {
  Listed: Listed;
}

type ByLiteral = { Listed: Listed };

const legacy: { nope: boolean } = { nope: false };

// An interface, a type literal and an empty record are all accepted as the map of a legacy container.
export const viaInterface = declareContainerTokens<ByInterface>(legacy);
export const viaLiteral = declareContainerTokens<ByLiteral>(legacy);
export const viaRecord = declareContainerTokens<Record<string, never>>(legacy);

export const listed: Listed = viaInterface.Listed;

// Unvalidated trust boundary: the annotation is not checked against the value, so a lying one still compiles.
export const lying = declareContainerTokens<ByLiteral>({ other: 1 });
export const lied: Listed = lying.Listed;
