export interface PageCommand {
  file: string
  /** 1-based line of the command in its page. */
  line: number
  /** What fetches the package: `npx`, `pnpm add`, `npm create`, or `bare` for a command with no runner. */
  via: string
  /** The package name, without `npm:` and without a version. */
  package: string
  /** True when an installed bin of that name is run before the registry is asked. */
  bin: boolean
}

export interface ProjectPackages {
  names: readonly string[]
  bins: readonly string[]
}

export interface Page {
  file: string
  text: string
}

/** The one list of what a page may run besides the project: a package name, or `bin:<name>` for an installed bin. */
export const ALLOWED: readonly string[]

/** The tracked Markdown pages of the repository at `root`, without those that are not the project's to edit. */
export function projectPages(root: string): string[]

/** The names and bins of the `packages/*` manifests of `root` that are not private. */
export function projectPackages(root: string): ProjectPackages

/** The commands the pages give, and one line per problem: `refused <file>:<line> <via> <package>` or `unused-allowed <entry>`. */
export function checkCommands(options: { pages: readonly Page[]; project: ProjectPackages; allowed: readonly string[] }): {
  commands: PageCommand[]
  problems: string[]
}
