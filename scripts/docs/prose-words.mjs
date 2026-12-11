// Counts the prose words of Markdown pages: headings, paragraphs, lists, table cells, inline code, link text.
// Not counted: frontmatter, fenced code blocks, `<<<` include lines, HTML and Vue tags.
// Usage: node scripts/docs/prose-words.mjs [--max <n>] [--json] <file|dir>...
// Output: `<count>\t<path>` per file, then `<total>\ttotal`; with --json `{"files":[{"path","words"}],"total"}`.
// Exit: 0 ok, 1 a file has more than --max words (stderr: `<count>\t<path> > <n>`), 2 usage error.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const FENCE = /^\s*(`{3,}|~{3,})/

/** The lines of a page outside frontmatter, fenced code blocks and `<<<` lines, with their 1-based number. */
export function proseLines(markdown) {
  const lines = markdown.split('\n')
  const kept = []
  let index = 0
  if (lines[0]?.trim() === '---') {
    const close = lines.findIndex((text, at) => at > 0 && text.trim() === '---')
    if (close !== -1) index = close + 1
  }
  let fence = null
  for (; index < lines.length; index++) {
    const text = lines[index]
    if (fence) {
      const closing = text.match(FENCE)
      if (closing && closing[1][0] === fence.char && closing[1].length >= fence.length && text.trim() === closing[1]) fence = null
      continue
    }
    const opening = text.match(FENCE)
    if (opening) {
      fence = { char: opening[1][0], length: opening[1].length }
      continue
    }
    if (text.startsWith('<<<')) continue
    kept.push({ line: index + 1, text })
  }
  return kept
}

/** The prose words of a page: whitespace-separated tokens with a letter or a digit. */
export function proseWords(markdown) {
  let count = 0
  for (const { text } of proseLines(markdown)) {
    let line = text.replace(/<\/?[A-Za-z][^>]*>/g, ' ')
    const container = line.match(/^\s*:::\s*(\S*)\s*(.*)$/)
    if (container) line = container[2]
    if (line.trimStart().startsWith('|')) line = line.replace(/(?<!\\)\|/g, ' ')
    for (const token of line.split(/\s+/)) if (/[\p{L}\p{N}]/u.test(token)) count++
  }
  return count
}

function markdownFiles(target) {
  if (!statSync(target).isDirectory()) return [target]
  const found = []
  for (const entry of readdirSync(target, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    if (entry.name === 'node_modules') continue
    const full = path.join(target, entry.name)
    if (entry.isDirectory()) found.push(...markdownFiles(full))
    else if (entry.name.endsWith('.md')) found.push(full)
  }
  return found
}

function usage(message) {
  process.stderr.write(`${message}\nUsage: node scripts/docs/prose-words.mjs [--max <n>] [--json] <file|dir>...\n`)
  return 2
}

export function main(argv) {
  let max
  let json = false
  const targets = []
  for (let at = 0; at < argv.length; at++) {
    const arg = argv[at]
    if (arg === '--json') json = true
    else if (arg === '--max') {
      const value = argv[++at]
      if (value === undefined || !/^\d+$/.test(value)) return usage('--max needs an integer')
      max = Number(value)
    } else if (arg.startsWith('--')) return usage(`unknown option ${arg}`)
    else targets.push(arg)
  }
  if (targets.length === 0) return usage('no path')
  const files = []
  for (const target of targets) {
    let found
    try {
      found = markdownFiles(target)
    } catch {
      return usage(`no such path: ${target}`)
    }
    for (const file of found) files.push({ path: file, words: proseWords(readFileSync(file, 'utf8')) })
  }
  const total = files.reduce((sum, file) => sum + file.words, 0)
  process.stdout.write(
    json
      ? `${JSON.stringify({ files, total })}\n`
      : `${files.map((file) => `${file.words}\t${file.path}\n`).join('')}${total}\ttotal\n`,
  )
  const over = max === undefined ? [] : files.filter((file) => file.words > max)
  for (const file of over) process.stderr.write(`${file.words}\t${file.path} > ${max}\n`)
  return over.length > 0 ? 1 : 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main(process.argv.slice(2))
