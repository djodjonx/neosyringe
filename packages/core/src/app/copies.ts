import type { CopyMapping } from '../generator';
import type { PlannedCopy, PlannedEdit } from '../model/sourceEdit';

/**
 * Turns the copies a Generator rendered into the copies of an edit. `files` is the list of source
 * files of the map, the transformed file first; a file not in it yet is appended, so the order of
 * `files` is the order of first use. Positions stay UTF-16 offsets: the line and the column are
 * computed once the text of each source is known.
 */
export function copiesToSegments(copies: readonly CopyMapping[], files: string[]): PlannedCopy[] {
  return copies.map((copy) => {
    let source = files.indexOf(copy.sourceFile);
    if (source < 0) source = files.push(copy.sourceFile) - 1;
    return { gen: copy.generatedStart, orig: copy.sourceStart, length: copy.length, source };
  });
}

/** Two container edits that overlap would leave one container untransformed: the build stops. */
export function assertNoOverlappingContainerEdits(edits: readonly PlannedEdit[], fileName: string): void {
  const ordered = [...edits].sort((a, b) => a.start - b.start);
  for (let index = 1; index < ordered.length; index += 1) {
    const prev = ordered[index - 1];
    const next = ordered[index];
    if (prev === undefined || next === undefined) continue;
    if (next.start < prev.end) {
      throw new Error(
        `[NeoSyringe] two container edits overlap in ${fileName}; a container would be left untransformed.`,
      );
    }
  }
}
