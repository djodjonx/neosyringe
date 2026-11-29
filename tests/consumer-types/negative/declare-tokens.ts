import { declareContainerTokens } from '@djodjonx/neosyringe';

declare const legacy: object;

// A primitive is not the map of a container.
export const asString = declareContainerTokens<string>(legacy);
export const asNumber = declareContainerTokens<number>(legacy);
