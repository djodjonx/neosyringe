/** Where a registration or an error sits: the position of an unstamped error, and one spelling per file name. */

/** Where an error that was never stamped sits: nowhere. The position of an analysed graph always holds an origin. */
export const NO_ORIGIN = { file: '', start: 0, length: 0 };

/** A file name as one spelling, so two names of one file compare equal. `undefined` stays `undefined`. */
export function normalizeFile(fileName: string | undefined): string | undefined {
  return fileName?.replace(/\\/g, '/');
}
