// Checks that the Upgrading page has its section for the minor of the runtime: the newest `## X.Y → X.Y` heading ends on it.
// Used by tests/ci/upgrading-page.test.ts on the real page and on fixtures.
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
