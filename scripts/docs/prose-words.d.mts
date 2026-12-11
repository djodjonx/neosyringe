export interface ProseLine {
  /** 1-based line number in the page. */
  line: number
  /** The line as written. */
  text: string
}

/** The lines of a page that are prose: outside frontmatter, fenced code blocks and `<<<` include lines. */
export function proseLines(markdown: string): ProseLine[]

/** The number of prose words of a page. */
export function proseWords(markdown: string): number

/** The CLI: the exit code for `argv` (no `node`, no script). */
export function main(argv: readonly string[]): number
