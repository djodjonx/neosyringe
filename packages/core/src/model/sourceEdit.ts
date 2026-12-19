/** A text change: the range `[start, end)` of the original text becomes `text`. A pure insertion has `start === end`. */
export type SourceEdit = { start: number; end: number; text: string };

/**
 * A range of an edit's text copied from one source. `gen` is where it starts in the edit text, `orig` where it starts in the
 * source, both in UTF-16 units. `source` is an index into the sources of the map: 0 is the transformed file, the default.
 */
export interface PlannedCopy {
  gen: number;
  orig: number;
  length: number;
  source?: number;
}

/** An edit of a plan: the text of a container may be copied from the file, so the edit carries where each range came from. */
export interface PlannedEdit extends SourceEdit {
  copies?: PlannedCopy[];
}

/** A use of `useInterface` or `useProperty` that the build met first, kept to find a second one that hashes to the same id. */
export type UsedTokenEntry = {
  file: string;
  line: number;
  column: number;
  interfaceName: string;
  /** Full canonical descriptor, kept so a later file can detect a hash collision. */
  descriptor: string;
};
