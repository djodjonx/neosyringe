// Checks that the Upgrading page has its section for the minor of the runtime: the newest `## X.Y → X.Y` heading ends on it.
// The text of a release is written on `main` under `## Unreleased`: the release pull request only renames that heading. The
// other functions read the section of a release under either heading, and name a breaking change that has no text.
// Used by tests/ci/upgrading-page.test.ts and tests/ci/changelog-migration.test.ts on the real page and on fixtures.
import { proseLines } from './prose-words.mjs'

const PAGE = 'docs/guide/upgrading.md'
const STEP = /^## \d+\.\d+ → (\d+\.\d+)\s*$/

/**
 * @param {string} page The text of the page. The newest section is the first one, headings in a fence left out.
 * @param {string} runtimeVersion The `X.Y.Z` of `@djodjonx/neosyringe`.
 * @returns {string[]} An empty list when the newest section ends on the minor of the runtime.
 */
export function checkUpgrading(page, runtimeVersion) {
  const current = runtimeVersion.split('.').slice(0, 2).join('.')
  const newest = proseLines(page).map(({ text }) => STEP.exec(text)?.[1]).find((end) => end !== undefined)
  if (newest === undefined) return [`${PAGE}: no \`## X.Y → X.Y\` section, the runtime is ${runtimeVersion}`]
  if (newest === current) return []
  if (current.localeCompare(newest, 'en', { numeric: true }) > 0) {
    return [`${PAGE}: the section \`## ${newest} → ${current}\` is missing, the runtime is ${runtimeVersion}`]
  }
  return [`${PAGE}: the newest section ends on ${newest}, the runtime is still ${runtimeVersion}`]
}

const UNRELEASED = /^## Unreleased\s*$/
/** The last change published before the first release this list of actions covers. */
const LAST_PUBLISHED = 52

/** The line numbers, from 1, of the headings outside a fence that the pattern matches. */
function headingLines(page, pattern) {
  return proseLines(page).filter(({ text }) => pattern.test(text)).map(({ line }) => line)
}

/**
 * @param {string} page The text of the page.
 * @param {string} release The `X.Y` of a release.
 * @returns {string} The section `## … → X.Y`, else `## Unreleased`, its heading included. Empty when the page has neither.
 */
export function releaseSection(page, release) {
  const published = new RegExp(`^## \\d+\\.\\d+ → ${release.replaceAll('.', '\\.')}\\s*$`)
  const start = headingLines(page, published)[0] ?? headingLines(page, UNRELEASED)[0]
  if (start === undefined) return ''
  const end = headingLines(page, /^## /).find((line) => line > start)
  return page.split('\n').slice(start - 1, end === undefined ? undefined : end - 1).join('\n')
}

/**
 * The page as the release pull request of 0.7 leaves it.
 *
 * @param {string} page The text of the page.
 * @returns {string} `## Unreleased` renamed to `## 0.6 → 0.7`. A page that has `## 0.6 → 0.7` is returned as it is: its
 * `## Unreleased` holds a later release.
 */
export function renameUnreleased(page) {
  const start = headingLines(page, UNRELEASED)[0]
  if (start === undefined || headingLines(page, /^## 0\.6 → 0\.7\s*$/).length > 0) return page
  const lines = page.split('\n')
  lines[start - 1] = '## 0.6 → 0.7'
  return lines.join('\n')
}

/** A text without case, backticks, `#` and line wraps. */
function plain(text) {
  return text.toLowerCase().replace(/[`#]/g, ' ').replace(/\s+/g, ' ').trim()
}

/**
 * @param {string} section A part of the page.
 * @returns {string[]} Its notes, the blocks between blank lines, fence markers left out: no case, backticks, `#` or wraps.
 */
export function notesOf(section) {
  return section
    .split(/\n[ \t]*\n/)
    .map((block) => plain(block.split('\n').filter((line) => !/^\s*(`{3,}|~{3,})/.test(line)).join('\n')))
    .filter((note) => note !== '')
}

/**
 * @param {string} page The text of the page.
 * @param {string} table The table of the breaking changes: a row ends on its `what to do` cell.
 * @param {readonly { id: string, release: string, phrases: readonly string[] }[]} changes
 * @returns {string[]} The ids of the rows above MG-52 with no entry, or with no phrase that is both in the `what to do`
 * cell of the row and in exactly one note of the section of its release.
 */
export function missingChanges(page, table, changes) {
  const missing = []
  for (const row of table.split('\n').filter((line) => line.startsWith('|'))) {
    const id = /\((MG-(\d+))\)/.exec(row)
    if (id === null || Number(id[2]) <= LAST_PUBLISHED) continue
    const change = changes.find((entry) => entry.id === id[1])
    const action = plain(row.split(/(?<!\\)\|/).at(-2) ?? '')
    const notes = change === undefined ? [] : notesOf(releaseSection(page, change.release))
    const told = (change?.phrases ?? []).map(plain).some((phrase) =>
      phrase !== '' && action.includes(phrase) && notes.filter((note) => note.includes(phrase)).length === 1)
    if (!told) missing.push(id[1])
  }
  return missing
}
