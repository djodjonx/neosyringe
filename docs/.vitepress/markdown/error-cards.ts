import type { MarkdownRenderer } from 'vitepress'

type Token = ReturnType<MarkdownRenderer['parse']>[number]

const BUILD = '**Reported at build time:**'
const RUN = '**Thrown at run time by the generated container:**'
const CODE = /^NEO_[A-Z0-9_]+/

/** The `NEO_*` codes written as code spans in a paragraph. */
function codesOf(inline: Token): string[] {
  return (inline.children ?? []).filter((part) => part.type === 'code_inline' && CODE.test(part.content)).map((part) => part.content)
}

/**
 * The error reference as cards (DESIGN.md "Error entry"). Each `## NEO_*` heading of a page, and what follows it up to the
 * next heading of level 1 or 2, is wrapped in a `<section class="neo-error">`: the heading and its version Badge, the kind
 * ("Build time" or "Run time"), a Copy link button, then the body. A heading that is not a `NEO_*` code is no card.
 *
 * The kind comes from the two lists at the top of the page, `**Reported at build time:**` and `**Thrown at run time by the
 * generated container:**`. A code in neither list, or in both, throws: the build of the site stops.
 *
 * Inside a card, a `**Fix**` that follows another line of the same paragraph opens its own line: the soft break before it
 * becomes a `<br>`. A Fix that opens a paragraph, and every line outside a card, render as before.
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

    // Where each card ends, read before any insert: the heading that follows it, or the end of the page.
    const ends = heads.map(({ open }) => {
      for (let i = open + 3; i < tokens.length; i++) {
        const token = tokens[i]!
        if (token.type === 'heading_open' && token.level === 0 && (token.tag === 'h1' || token.tag === 'h2')) return i
      }
      return tokens.length
    })

    // A Fix after a soft break starts on its own line. Read before any insert: the positions are those of the page.
    heads.forEach(({ open }, k) => {
      for (let i = open + 3; i < ends[k]!; i++) {
        const token = tokens[i]!
        if (token.type !== 'inline') continue
        const parts = token.children ?? []
        parts.forEach((part, at) => {
          if (part.type !== 'softbreak') return
          // markdown-it leaves an empty text token between the break and the strong
          let next = at + 1
          while (parts[next]?.type === 'text' && parts[next]?.content === '') next++
          if (parts[next]?.type === 'strong_open' && parts[next + 1]?.content === 'Fix') part.type = 'hardbreak'
        })
      }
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
      tokens.splice(ends[k]!, 0, html('</div>\n</section>\n'))
      tokens.splice(
        open + 3,
        0,
        html(`<span class="neo-kind">${inBuild ? 'Build time' : 'Run time'}</span>\n<ErrorCopyLink anchor="${id}" />\n</header>\n<div class="neo-error-body">\n`),
      )
      tokens.splice(open, 0, html(`<section class="neo-error" data-code="${code}" data-kind="${inBuild ? 'build' : 'run'}" aria-labelledby="${id}">\n<header class="neo-error-head">\n`))
    }
  })
}
