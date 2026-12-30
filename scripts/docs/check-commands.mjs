// Reads the commands of the tracked Markdown pages: each package a page runs or installs is one the project publishes,
// or one of `ALLOWED`. A name the project does not hold is a name anyone can take on the registry.
// Read: fenced blocks, YAML `run:`, JSON `scripts`, inline code, a quoted `--exec`.
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

/** The one list of what a page may run besides the project: a package name, or `bin:<name>` for an installed bin. */
export const ALLOWED = [
  // The compilers and bundlers the setup pages install next to the project's packages.
  'typescript',
  'ts-patch',
  'vite',
  'esbuild',
  'esbuild-loader',
  'ts-loader',
  'rollup',
  'rollup-plugin-esbuild',
  'rolldown',
  'webpack',
  '@rspack/core',
  'tsup',
  'next',
  // The PostCSS plugin a Next.js starter with Tailwind needs to build with webpack.
  '@tailwindcss/postcss',
  '@types/node',
  // The benchmark notes run it.
  'vitest',
  // `tsc` of an installed `typescript`: the npm package of that name is another one.
  'bin:tsc',
]

/** The tracked pages the check leaves out. */
const EXCLUDED = [
  // Pinned copies of the official templates: their pages are not the project's.
  /^tests\/templates\/pinned\//,
  // A changelog records what a past release said.
  /changelog\.md$/i,
  // The audit records are frozen.
  /^audit\//,
]

export function projectPages(root) {
  const tracked = execFileSync('git', ['ls-files', '-z', '*.md'], { cwd: root, encoding: 'utf8' }).split('\0')
  return tracked.filter((file) => file !== '' && !EXCLUDED.some((pattern) => pattern.test(file)))
}

export function projectPackages(root) {
  const names = []
  const bins = []
  for (const folder of readdirSync(path.join(root, 'packages')).sort()) {
    const file = path.join(root, 'packages', folder, 'package.json')
    if (!existsSync(file)) continue
    const manifest = JSON.parse(readFileSync(file, 'utf8'))
    if (manifest.private === true || typeof manifest.name !== 'string') continue
    names.push(manifest.name)
    if (typeof manifest.bin === 'string') bins.push(manifest.name.replace(/^@[^/]+\//, ''))
    else bins.push(...Object.keys(manifest.bin ?? {}))
  }
  return { names, bins }
}

// ---------------------------------------------------------------- one command line

/** The words of a shell line, one list per command: quotes hold a word together, `#` starts a comment. */
function shellCommands(line) {
  const commands = [[]]
  let word = null
  const endWord = () => {
    if (word) commands.at(-1).push(word)
    word = null
  }
  const endCommand = () => {
    endWord()
    commands.push([])
  }
  for (let at = 0; at < line.length; at++) {
    const char = line[at]
    // A quote opens a word or an option value only: the apostrophe of `don't` holds nothing.
    if ((char === '"' || char === "'") && (!word || word.text.endsWith('='))) {
      let end = at + 1
      while (end < line.length && line[end] !== char) end += char === '"' && line[end] === '\\' ? 2 : 1
      if (end < line.length) {
        const text = line.slice(at + 1, end)
        word = { text: (word?.text ?? '') + (char === '"' ? text.replace(/\\(["\\])/g, '$1') : text), quoted: true }
        at = end
        continue
      }
    }
    if (/\s/.test(char)) endWord()
    else if (char === '#' && !word) break
    else if (';|()`'.includes(char) || (char === '&' && !word?.text.endsWith('>'))) endCommand()
    else word = { text: (word?.text ?? '') + char, quoted: word?.quoted ?? false }
  }
  endWord()
  return commands.filter((words) => words.length > 0)
}

/** Flags whose next word is their value, not a package. */
const VALUE_FLAGS = new Set(['--registry', '--prefix', '--filter', '-F', '--dir', '-C', '--cwd', '--workspace', '--tag', '--cache', '--omit', '--include', '--name'])

/** A placeholder, a variable, a local path or a local archive: nothing the registry is asked for. */
const NOT_A_PACKAGE = /^(?:[<[{$./~]|…|file:|workspace:|link:)|\.tgz$/

/** `npm:@scope/name@1` is `@scope/name`, with a version. An alias `a@npm:b` fetches `b`. */
function packageOf(spec) {
  const plain = spec.replace(/[.,:!?]+$/, '').replace(/^.*?npm:/, '')
  const at = plain.indexOf('@', 1)
  return { name: at === -1 ? plain : plain.slice(0, at), versioned: at !== -1 }
}

/** `npm create x` fetches `create-x`, `@s` fetches `@s/create`, `@s/x` fetches `@s/create-x`. */
function createPackage(name) {
  if (!name.startsWith('@')) return `create-${name}`
  const [scope, rest] = name.split('/')
  return rest ? `${scope}/create-${rest}` : `${scope}/create`
}

/** The words that are no flag and no flag value, up to a redirect. */
function operands(words) {
  const found = []
  for (let at = 0; at < words.length; at++) {
    const { text } = words[at]
    if (/^\d?[<>]{1,2}$|^\d?>/.test(text)) break
    if (VALUE_FLAGS.has(text)) at++
    else if (!text.startsWith('-')) found.push(text)
  }
  return found
}

/** A package manager and its subcommand: what the words after it name. */
const MANAGERS = {
  npm: { install: 'install', i: 'install', add: 'install', exec: 'exec', x: 'exec', create: 'create', init: 'create' },
  pnpm: { install: 'install', i: 'install', add: 'install', dlx: 'dlx', create: 'create' },
  yarn: { install: 'install', add: 'install', dlx: 'dlx', create: 'create' },
  bun: { install: 'install', i: 'install', add: 'install', a: 'install', x: 'exec', create: 'create' },
  deno: { install: 'install', i: 'install', add: 'install' },
}

/** The runners that run an installed bin before they ask the registry. */
const RUNS_A_BIN = new Set(['npx', 'bunx', 'bun x', 'npm exec'])

/** The packages a runner fetches: those of `-p`, else its first operand. `inner` reads a `-c` command. */
function runnerPackages(words, via, inner) {
  const bin = RUNS_A_BIN.has(via)
  const found = []
  let explicit = false
  for (let at = 0; at < words.length; at++) {
    const { text } = words[at]
    if (text === '-p' || text === '--package') {
      explicit = true
      const next = words[++at]?.text
      if (next) found.push({ via, spec: next, bin: false })
    } else if (text.startsWith('--package=')) {
      explicit = true
      found.push({ via, spec: text.slice('--package='.length), bin: false })
    } else if (text === '-c' || text === '--call') {
      explicit = true
      inner(words[++at]?.text ?? '')
    } else if (VALUE_FLAGS.has(text) || (via === 'npm exec' && text === '-w')) at++
    else if (text === '--') {
      if (explicit) break
    } else if (!text.startsWith('-')) {
      // With `-p`, the first operand is a bin of that package, not a package.
      if (!explicit) found.push({ via, spec: text, bin })
      break
    }
  }
  return found
}

/** The package specs one command (a word list) fetches. */
function fetched(words, inner) {
  for (let at = 0; at < words.length; at++) {
    const head = words[at].text
    if (head === 'npx' || head === 'bunx') return runnerPackages(words.slice(at + 1), head, inner)
    if (!Object.hasOwn(MANAGERS, head)) continue
    let next = at + 1
    // `--package` may stand before `dlx` or `exec`.
    const picked = []
    while (next < words.length) {
      const { text } = words[next]
      if (text === '-p' || text === '--package') {
        picked.push(...words.slice(next, next + 2))
        next += 2
      } else if (text.startsWith('--package=')) picked.push(words[next++])
      // `-w` of npm takes the workspace name, that of pnpm takes nothing.
      else if (VALUE_FLAGS.has(text) || (head === 'npm' && text === '-w')) next += 2
      else if (head === 'yarn' && text === 'workspace') next += 2
      else if (text.startsWith('-') || (head === 'yarn' && text === 'global')) next += 1
      else break
    }
    const sub = words[next]?.text ?? ''
    if (!Object.hasOwn(MANAGERS[head], sub)) continue
    const kind = MANAGERS[head][sub]
    const rest = words.slice(next + 1)
    const via = `${head} ${sub}`
    if (kind === 'exec' || kind === 'dlx') return runnerPackages([...picked, ...rest], kind === 'exec' && head === 'npm' ? 'npm exec' : via, inner)
    const specs = operands(rest)
    if (kind === 'install') return specs.map((spec) => ({ via, spec, bin: false }))
    return specs.slice(0, 1).map((spec) => ({ via, spec, bin: false, create: true }))
  }
  return []
}

/**
 * The packages of one line. `bare` is for a line that is a command for sure: its first word `neosyringe` runs the
 * unscoped name. Any other first word is a local command.
 */
function lineCommands(line, bare) {
  const found = []
  const inner = (text) => found.push(...lineCommands(text, bare))
  for (const words of shellCommands(line)) {
    const first = words.find(({ text }) => !/^(?:[$>-]|[A-Za-z_]\w*=.*)$/.test(text))
    if (bare && first?.text === 'neosyringe') found.push({ via: 'bare', package: 'neosyringe', bin: true })
    for (const { via, spec, bin, create } of fetched(words, inner)) {
      if (NOT_A_PACKAGE.test(spec)) continue
      const { name, versioned } = packageOf(spec)
      // A version asks the registry, whatever is installed.
      if (name) found.push({ via, package: create ? createPackage(name) : name, bin: bin && !versioned })
    }
    words.forEach(({ text, quoted }, at) => {
      const next = words[at + 1]
      if (text === '--exec' && next?.quoted) inner(next.text)
      else if (quoted && text.startsWith('--exec=')) inner(text.slice('--exec='.length))
    })
  }
  return found
}

// ---------------------------------------------------------------- one page

const SHELL = new Set(['', 'sh', 'bash', 'shell', 'zsh', 'console', 'shellscript', 'powershell', 'ps1', 'cmd'])
const FENCE = /^[\s>]*(`{3,}(?=[^`]*$)|~{3,})\s*([\w-]*)/

/** The lines as `[number, text]`, a trailing `\` joined with the next one. */
function continued(lines) {
  const joined = []
  let open = false
  for (const [number, text] of lines) {
    if (open) joined.at(-1)[1] += ` ${text.trim()}`
    else joined.push([number, text])
    open = /\\\s*$/.test(joined.at(-1)[1])
    if (open) joined.at(-1)[1] = joined.at(-1)[1].replace(/\\\s*$/, '')
  }
  return joined
}

/** A quoted YAML scalar without its quotes and its trailing comment; any other value as it is. */
function unquoted(value) {
  const match = /^(?:"((?:\\.|[^"\\])*)"|'((?:''|[^'])*)')(?:\s+#.*)?$/.exec(value)
  if (!match) return value
  return match[1] === undefined ? match[2].replaceAll("''", "'") : match[1].replace(/\\(["\\])/g, '$1')
}

/** The `run:` commands of a YAML block, then its other lines, which may still name a runner. */
function yamlLines(lines) {
  const runs = []
  const others = []
  for (let at = 0; at < lines.length; at++) {
    const [number, text] = lines[at]
    const run = /^([\s-]*)run:\s*(.*)$/.exec(text)
    if (!run) {
      others.push([number, text])
      continue
    }
    const value = run[2].trim()
    if (!/^[|>][-+]?(?:\s+#.*)?$/.test(value)) {
      runs.push([number, unquoted(value)])
      continue
    }
    const block = []
    while (at + 1 < lines.length && (lines[at + 1][1].trim() === '' || lines[at + 1][1].search(/\S/) > run[1].length)) block.push(lines[++at])
    // A folded block `>` is one line.
    if (value.startsWith('>') && block.length > 0) runs.push([block[0][0], block.map(([, line]) => line.trim()).join(' ')])
    else runs.push(...continued(block))
  }
  return { runs, others }
}

/** The values of the `scripts` objects of a block, as `[number, command]`. */
function scriptLines(lines) {
  const body = lines.map(([, text]) => text).join('\n')
  const found = []
  for (const open of body.matchAll(/"scripts"\s*:\s*\{/g)) {
    const entry = /(?:\s|,|\/\/[^\n]*)*"(?:\\.|[^"\\\n])*"\s*:\s*"((?:\\.|[^"\\\n])*)"/y
    entry.lastIndex = open.index + open[0].length
    for (let match = entry.exec(body); match; match = entry.exec(body)) {
      const number = lines[0][0] + body.slice(0, entry.lastIndex).split('\n').length - 1
      found.push([number, match[1].replace(/\\(["\\/])/g, '$1')])
    }
  }
  return found
}

/** The commands of one fenced block. */
function fenceCommands(language, lines) {
  if (lines.length === 0) return []
  const read = (entries, bare) => entries.flatMap(([line, text]) => lineCommands(text, bare).map((command) => ({ line, ...command })))
  const scripts = read(scriptLines(lines), true)
  if (language === 'yaml' || language === 'yml') {
    const { runs, others } = yamlLines(lines)
    return [...read(runs, true), ...read(others, false), ...scripts]
  }
  return [...read(continued(lines), SHELL.has(language)), ...scripts]
}

/** The commands of the inline code spans of one paragraph. A lone name in a span is a name, not a command. */
function inlineCommands(paragraph) {
  if (paragraph.length === 0) return []
  const body = paragraph.map(([, text]) => text).join('\n')
  return [...body.matchAll(/(?<!`)(`+)(?!`)([\s\S]*?[^`])\1(?!`)/g)].flatMap((match) => {
    const line = paragraph[0][0] + body.slice(0, match.index).split('\n').length - 1
    // A table cell writes `|` as `\|`.
    const code = match[2].replaceAll('\\|', '|').replaceAll('\n', ' ').trim()
    return lineCommands(code, /\s/.test(code)).map((command) => ({ line, ...command }))
  })
}

/** Every command of a page, in the order of its blocks. */
function pageCommands(markdown) {
  const lines = markdown.split('\n').map((text, index) => [index + 1, text.replace(/\r$/, '')])
  const found = []
  let paragraph = []
  const flush = () => {
    found.push(...inlineCommands(paragraph))
    paragraph = []
  }
  for (let at = 0; at < lines.length; at++) {
    const open = FENCE.exec(lines[at][1])
    if (!open) {
      if (lines[at][1].trim() === '') flush()
      else paragraph.push(lines[at])
      continue
    }
    flush()
    const close = new RegExp(`^[\\s>]*${open[1][0]}{${open[1].length},}\\s*$`)
    const quoted = lines[at][1].trimStart().startsWith('>')
    const block = []
    while (at + 1 < lines.length && !close.test(lines[++at][1])) {
      block.push(quoted ? [lines[at][0], lines[at][1].replace(/^\s*> ?/, '')] : lines[at])
    }
    found.push(...fenceCommands(open[2].toLowerCase(), block))
  }
  flush()
  return found
}

export function checkCommands({ pages, project, allowed }) {
  const commands = pages.flatMap(({ file, text }) => pageCommands(text).map((command) => ({ file, ...command })))
  const published = new Set([...project.names, ...project.bins])
  const used = new Set()
  const problems = []
  for (const { file, line, via, package: name, bin } of commands) {
    // A published name passes everywhere; a bin, of the project or of the list, only where it is looked for first.
    const entry = allowed.includes(name) ? name : bin && allowed.includes(`bin:${name}`) ? `bin:${name}` : undefined
    if (entry) used.add(entry)
    else if (!project.names.includes(name) && !(bin && published.has(name))) problems.push(`refused ${file}:${line} ${via} ${name}`)
  }
  for (const entry of allowed) if (!used.has(entry)) problems.push(`unused-allowed ${entry}`)
  return { commands, problems }
}
