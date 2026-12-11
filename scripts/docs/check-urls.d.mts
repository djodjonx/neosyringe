export interface CheckUrlsOptions {
  /** The built site, for example `docs/.vitepress/dist`. */
  dist: string
  /** The repository root: `docs/**` sources and the READMEs are read from it. */
  root: string
  publicUrls: readonly string[]
  redirects: Readonly<Record<string, string>>
}

/** One line per problem, `<kind> <path> [<file:line>]`. An empty list means the site keeps every published URL. */
export function checkUrls(options: CheckUrlsOptions): string[]
