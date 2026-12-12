import { parse } from 'yaml'
import { proseLines } from '../../../scripts/docs/prose-words.mjs'

/**
 * Checks on the Markdown pages of the site (#188). Styling lives in the theme, never in a page:
 * no `<style>` tag, no `style=` attribute, no emoji in a heading or in the hero and features of a home page.
 * Frontmatter, fenced code blocks and `<<<` include lines are not read as prose.
 */

const STYLE = /<style\b|\bstyle\s*=/i
const EMOJI = /\p{Extended_Pictographic}|\uFE0F/u
const HEADING = /^ {0,3}#{1,6}(\s|$)/

/** One `line:text` per prose line that holds a `<style>` tag or a `style=` attribute. */
export function findStyleViolations(markdown: string): string[] {
  return proseLines(markdown)
    .filter(({ text }) => STYLE.test(text))
    .map(({ line, text }) => `${line}:${text.trim()}`)
}

/** Every string of a value, depth first. */
function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(strings)
  if (value && typeof value === 'object') return Object.values(value).flatMap(strings)
  return []
}

/** One `line:text` per heading with an emoji, and one `frontmatter:text` per hero or feature string with an emoji. */
export function findEmojiViolations(markdown: string): string[] {
  const hits = proseLines(markdown)
    .filter(({ text }) => HEADING.test(text) && EMOJI.test(text))
    .map(({ line, text }) => `${line}:${text.trim()}`)
  const front = /^---\n([\s\S]*?)\n---(\n|$)/.exec(markdown)?.[1]
  if (front === undefined) return hits
  let data: { hero?: unknown; features?: unknown } | null = null
  try {
    data = parse(front) as { hero?: unknown; features?: unknown } | null
  } catch {
    return hits
  }
  for (const text of [...strings(data?.hero), ...strings(data?.features)]) {
    if (EMOJI.test(text)) hits.push(`frontmatter:${text}`)
  }
  return hits
}
