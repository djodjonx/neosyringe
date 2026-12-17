export interface SincePackage {
  readonly name: string
  readonly version: string
}

export interface CheckSinceResult {
  /** The number of .md pages read under the docs root. */
  scanned: number
  /** One line per problem, `<path>:<line> <reason>`, the path relative to the docs root. An empty list means every Since line is valid. */
  problems: string[]
}

/** Checks every `**Since:**` line of the pages under `docsRoot` against the versions of the packages. */
export function checkSince(docsRoot: string, packages: readonly SincePackage[]): CheckSinceResult
