export const PAIRINGS: readonly { readonly typescript: string; readonly tsPatch: 3 | 4 }[];

/** `3` or `4` when `version` is an exact x.y.z inside a `PAIRINGS` line, otherwise `undefined`. */
export function tsPatchMajorFor(version: string): 3 | 4 | undefined;
