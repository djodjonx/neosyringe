/**
 * Checks that the newest `## X.Y → X.Y` section of the Upgrading page ends on the minor of the runtime version. One line per
 * problem, which names the page. An empty list means the page is up to date.
 */
export function checkUpgrading(page: string, runtimeVersion: string): string[]

/** The section `## … → X.Y` of a release, else `## Unreleased`, its heading included. Empty when the page has neither. */
export function releaseSection(page: string, release: string): string

/** `## Unreleased` renamed to `## 0.6 → 0.7`, on a page that lacks `## 0.6 → 0.7`. */
export function renameUnreleased(page: string): string

/** The notes of a part of the page: its blocks between blank lines, without case, backticks, `#` or line wraps. */
export function notesOf(section: string): string[]

/**
 * The ids of the breaking changes above MG-52 whose action the page does not tell: no entry in the list, or no phrase that is
 * both in the `what to do` cell of the row and in exactly one note of the section of its release.
 */
export function missingChanges(
  page: string,
  table: string,
  changes: readonly { id: string, release: string, phrases: readonly string[] }[],
): string[]
