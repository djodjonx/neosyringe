import type { MarkdownRenderer } from 'vitepress'

type Token = ReturnType<MarkdownRenderer['parse']>[number]

const BUILD = '**Reported at build time:**'
const RUN = '**Thrown at run time by the generated container:**'
const CODE = /^NEO_[A-Z0-9_]+/

/** The `NEO_*` codes written as code spans in a paragraph. */
function codesOf(inline: Token): string[] {
  return (inline.children ?? []).filter((part) => part.type === 'code_inline' && CODE.test(part.content)).map((part) => part.content)
}

/** markdown-it opens a paragraph with an empty text token before a strong: it is not part of the text. */
function withoutEmptyStart(children: Token[]): Token[] {
  let from = 0
  while (children[from]?.type === 'text' && children[from]?.content === '') from++
  return children.slice(from)
}

/** The four fields of an entry, in the order of the page. */
const FIELDS = new Set(['Message', 'Cause', 'Fix', 'Example'])

/** The field that a paragraph opens with (`**Fix**: ...`), or undefined. The first three children are `strong_open`, text, `strong_close`. */
function fieldOf(children: Token[]): string | undefined {
  const [open, text, close] = children
  return open?.type === 'strong_open' && close?.type === 'strong_close' && text?.type === 'text' && FIELDS.has(text.content) ? text.content : undefined
}

/** The children of a paragraph that opens with a field, cut where a new `**Fix**` starts after a line break: one list per Fix line. */
function lines(children: Token[]): Token[][] {
  const cuts: number[] = []
  children.forEach((part, at) => {
    if (part.type !== 'softbreak' && part.type !== 'hardbreak') return
    // markdown-it leaves an empty text token between the break and the strong
    let next = at + 1
    while (children[next]?.type === 'text' && children[next]?.content === '') next++
    if (children[next]?.type === 'strong_open' && children[next + 1]?.content === 'Fix') cuts.push(at, next)
  })
  const found: Token[][] = []
  let from = 0
  for (let i = 0; i < cuts.length; i += 2) {
    found.push(children.slice(from, cuts[i]))
    from = cuts[i + 1]!
  }
  found.push(children.slice(from))
  return found
}

/**
 * The error reference as cards (DESIGN.md "Error entry"). Each `## NEO_*` heading of a page, and what follows it up to the
 * next heading of level 1 or 2, is wrapped in a `<section class="neo-error">`. The header holds, in this order, the heading (the
 * code), the kind ("Build time" or "Run time"), the Since badge and a Copy link button. The body is a definition list.
 *
 * - Since: the label `Since` and a value. The value is the text of the `<Badge>` that the heading carries (`main only`), which
 *   leaves the heading, else `main`.
 * - The list has one pair for each field: `dt` is the label of a paragraph that opens with `**Message**`, `**Cause**`, `**Fix**`
 *   or `**Example**`, `dd` is the paragraph without its label, then every block up to the next label (fences, lists). A paragraph
 *   that holds several Fix lines gives one pair for each line.
 *
 * The kind comes from the two lists at the top of the page, `**Reported at build time:**` and `**Thrown at run time by the
 * generated container:**`. A code in neither list, or in both, throws: the build of the site stops.
 *
 * The text of the page and the `id` of each heading do not change: the card points at its heading with `aria-labelledby`
 * (the heading keeps the only `id`, which the outline and every link to `#neo-...` read).
 */
export function errorCards(md: MarkdownRenderer): void {
  md.core.ruler.push('neo_error_cards', (state) => {
    const tokens = state.tokens
    const heads: { open: number; code: string }[] = []
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i]!
      if (token.type !== 'heading_open' || token.level !== 0 || token.tag !== 'h2') continue
      const code = CODE.exec(tokens[i + 1]?.content ?? '')?.[0]
      if (code !== undefined) heads.push({ open: i, code })
    }
    if (heads.length === 0) return

    const build = new Set<string>()
    const run = new Set<string>()
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i]!
      if (token.type !== 'inline' || tokens[i - 1]?.type !== 'paragraph_open' || tokens[i - 1]?.level !== 0) continue
      if (token.content.startsWith(BUILD)) codesOf(token).forEach((code) => build.add(code))
      else if (token.content.startsWith(RUN)) codesOf(token).forEach((code) => run.add(code))
    }

    const html = (content: string): Token => {
      const token = new state.Token('html_block', '', 0)
      token.content = content
      token.block = true
      return token
    }

    /** A paragraph of the children, as the tokens that render it. */
    const paragraph = (children: Token[]): Token[] => {
      const open = new state.Token('paragraph_open', 'p', 1)
      open.block = true
      const inline = new state.Token('inline', '', 0)
      inline.block = true
      inline.children = children
      inline.content = children.map((part) => part.content).join('')
      const close = new state.Token('paragraph_close', 'p', -1)
      close.block = true
      return [open, inline, close]
    }

    /** The children after the label of a field: the colon and the spaces that follow the label are dropped. */
    const afterLabel = (children: Token[]): Token[] => {
      const rest = children.slice(3)
      const first = rest[0]
      if (first?.type === 'text') {
        first.content = first.content.replace(/^(:\s*|\s+)/, '')
        if (first.content === '') rest.shift()
      }
      return rest
    }

    // Where each card ends, read before any insert: the heading that follows it, or the end of the page.
    const ends = heads.map(({ open }) => {
      for (let i = open + 3; i < tokens.length; i++) {
        const token = tokens[i]!
        if (token.type === 'heading_open' && token.level === 0 && (token.tag === 'h1' || token.tag === 'h2')) return i
      }
      return tokens.length
    })

    // From the last card to the first, so an insert does not move the positions still to read.
    for (let k = heads.length - 1; k >= 0; k--) {
      const { open, code } = heads[k]!
      const inBuild = build.has(code)
      const inRun = run.has(code)
      if (inBuild === inRun) {
        throw new Error(`${code}: ${inBuild ? 'listed as reported at build time and as thrown at run time' : 'in neither list of reported at build time and thrown at run time'}`)
      }
      const id = tokens[open]!.attrGet('id') ?? code.toLowerCase().replaceAll('_', '-')

      // The Badge of the heading is the Since value: it leaves the heading.
      const heading = tokens[open + 1]!
      const parts = heading.children ?? []
      const badgeAt = parts.findIndex((part) => part.type === 'html_inline' && /^<Badge\b/.test(part.content))
      let since = 'main'
      if (badgeAt >= 0) {
        since = /\btext="([^"]*)"/.exec(parts[badgeAt]!.content)?.[1] ?? since
        parts.splice(badgeAt, 1)
        const before = parts[badgeAt - 1]
        if (before?.type === 'text') before.content = before.content.trimEnd()
      }
      // The permalink of the heading names it by its source text: the Badge is not part of the name.
      const unbadged = (text: string) => text.replace(/\s*<Badge\b[^>]*\/>/, '')
      heading.content = unbadged(heading.content)
      for (const part of parts) {
        const label = part.type === 'link_open' ? part.attrGet('aria-label') : null
        if (label !== null) part.attrSet('aria-label', unbadged(label))
      }

      // The body: the blocks of the card, grouped by field.
      const body: Token[] = []
      const loose: Token[] = []
      let field = false
      const end = ends[k]!
      for (let i = open + 3; i < end; ) {
        const first = tokens[i]!
        let last = i
        if (first.nesting === 1) while (!(tokens[last]!.nesting === -1 && tokens[last]!.level === first.level)) last++
        const block = tokens.slice(i, last + 1)
        i = last + 1
        const children = block[0]!.type === 'paragraph_open' ? withoutEmptyStart(block[1]!.children ?? []) : []
        const label = fieldOf(children)
        if (label === undefined) {
          ;(field ? body : loose).push(...block)
          continue
        }
        for (const line of label === 'Fix' ? lines(children) : [children]) {
          const rest = afterLabel(line)
          if (field) body.push(html('</dd>\n'))
          field = true
          body.push(html(`<dt>${fieldOf(line) ?? label}</dt>\n<dd>\n`))
          if (rest.length > 0) body.push(...paragraph(rest))
        }
      }
      if (field) body.push(html('</dd>\n'))

      tokens.splice(
        open + 3,
        end - (open + 3),
        html(
          `<span class="neo-kind">${inBuild ? 'Build time' : 'Run time'}</span>\n<span class="neo-since">\n<span class="neo-since-label">Since</span>\n<span class="neo-since-value">${md.utils.escapeHtml(since)}</span>\n</span>\n<ErrorCopyLink anchor="${id}" />\n</header>\n<div class="neo-error-body">\n`,
        ),
        ...loose,
        html('<dl class="neo-fields">\n'),
        ...body,
        html('</dl>\n</div>\n</section>\n'),
      )
      tokens.splice(open, 0, html(`<section class="neo-error" data-code="${code}" data-kind="${inBuild ? 'build' : 'run'}" aria-labelledby="${id}">\n<header class="neo-error-head">\n`))
    }
  })
}
