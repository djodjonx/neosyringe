// Checks every `**Since:**` line of the docs: one form, only in `docs/api/`, a known package, a version the package has reached, one line per entry.
// Used by tests/ci/docs-since.test.ts on the real docs and on fixtures.
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

const SKIPPED = new Set(['.vitepress/dist', '.vitepress/cache'])
const UNRELEASED = '- **Since:** unreleased'
const WITH_PACKAGE = /^- \*\*Since:\*\* `(@djodjonx\/[a-z-]+)` (\d+\.\d+\.\d+)$/
const FENCE = /^\s*(`{3,}|~{3,})/
const HEADING = /^#{2,3}\s/

/** Every .md page under `dir`, as a path relative to `root` with `/`; build output, cache and dependencies left out. */
function pagesUnder(root, dir = '') {
  const found = []
  for (const entry of readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const relative = dir === '' ? entry.name : `${dir}/${entry.name}`
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules' && !SKIPPED.has(relative)) found.push(...pagesUnder(root, relative))
    } else if (entry.name.endsWith('.md')) {
      found.push(relative)
    }
  }
  return found.sort()
}

/** The three numbers of `N.N.N`, to compare part by part. */
function parts(version) {
  return version.split('.').map(Number)
}

/** Positive when `a` is above `b`. */
function compare(a, b) {
  const left = parts(a)
  const right = parts(b)
  for (let index = 0; index < 3; index++) {
    if (left[index] !== right[index]) return left[index] - right[index]
  }
  return 0
}

/** The Since lines of a page, outside the fences, each with its line number (from 1) and the entry it sits in. */
function sinceLines(text) {
  const found = []
  let fence
  let entry = 0
  text.split(/\r?\n/).forEach((line, index) => {
    const opening = FENCE.exec(line)?.[1]
    if (fence !== undefined) {
      if (opening !== undefined && opening[0] === fence[0] && opening.length >= fence.length) fence = undefined
      return
    }
    if (opening !== undefined) {
      fence = opening
      return
    }
    if (HEADING.test(line)) entry++
    if (line.includes('**Since:**')) found.push({ line: index + 1, text: line, entry })
  })
  return found
}

/**
 * @param {string} docsRoot The docs folder.
 * @param {readonly { name: string, version: string }[]} packages The packages and their versions.
 * @returns {{ scanned: number, problems: string[] }} One problem per line, `<path>:<line> <reason>`, the path relative to `docsRoot`.
 */
export function checkSince(docsRoot, packages) {
  const pages = pagesUnder(docsRoot)
  const problems = []
  for (const page of pages) {
    const seen = new Set()
    for (const { line, text, entry } of sinceLines(readFileSync(path.join(docsRoot, page), 'utf8'))) {
      const reason = problemOf(page, text, packages, seen.has(entry))
      seen.add(entry)
      if (reason !== undefined) problems.push(`${page}:${line} ${reason}`)
    }
  }
  return { scanned: pages.length, problems }
}

/** The one reason a Since line fails, or undefined. */
function problemOf(page, text, packages, repeated) {
  if (!page.startsWith('api/')) return 'marker in guide'
  if (text !== UNRELEASED) {
    const match = WITH_PACKAGE.exec(text)
    if (match === null) return 'format'
    const [, name, version] = match
    const found = packages.find((candidate) => candidate.name === name)
    if (found === undefined) return 'unknown package'
    if (compare(version, found.version) > 0) return `version above ${name} ${found.version} (Since ${version})`
  }
  return repeated ? 'duplicate in entry' : undefined
}
