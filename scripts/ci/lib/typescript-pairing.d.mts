/** The supported lines: `tsPatch` is the ts-patch major that patches the line, `undefined` for a line that takes none (`tsc` 7 is native). */
export const PAIRINGS: readonly { readonly typescript: string; readonly tsPatch: 3 | 4 | undefined }[];

/** The line of `PAIRINGS` (`~7.1.2`) that holds `version`, an exact x.y.z, otherwise `undefined`. */
export function supportedLine(version: string): string | undefined;

/** `3` or `4` when `version` is an exact x.y.z inside a `PAIRINGS` line that takes ts-patch, otherwise `undefined`. */
export function tsPatchMajorFor(version: string): 3 | 4 | undefined;
