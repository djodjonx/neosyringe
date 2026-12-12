import type { MarkdownRenderer } from 'vitepress'

/** The fence languages that the site has no grammar for, and the language that highlights them. */
const ALIASES: Record<string, string> = { mts: 'ts', cts: 'ts' }

/**
 * The header row of a code block and the tabs of a code group (DESIGN.md "Code block").
 *
 * - A block shows its file name in the header row when its fence has one (`ts [app.ts]`), its language otherwise: the row is
 *   the `span.lang` of VitePress. The copy button stays the first child of the block and `pre` stays two siblings after it,
 *   which is what the copy handler of the theme reads.
 * - The `.tabs` row of a code group is a `tablist`. Each tab is a `<button role="tab">` (a `label` or an `input` with that role
 *   fails the accessibility audit): the selected one has `aria-selected="true"` and `tabindex="0"`, the others `false` and
 *   `-1`. The radio inputs stay in the page for the VitePress handler that switches the block, and are hidden from the
 *   keyboard and from assistive technology. A button names its radio in `data-for`: the theme clicks that radio.
 */
export function codeBlocks(md: MarkdownRenderer): void {
  const fence = md.renderer.rules.fence
  if (fence) {
    md.renderer.rules.fence = (...args) => {
      const [tokens, index] = args
      const token = tokens[index]!
      // VitePress removes the `[title]` from `info` before it renders the block: read it first.
      const title = /\[(.*)\]/.exec(token.info)?.[1]
      // `mts` has no grammar in the site: VitePress falls back to plain text, so the line has no break point and breaks inside a
      // word. The block is highlighted as `ts`, and its header keeps the name the page gave it.
      const lang = /^[^\s[{]*/.exec(token.info.trim())?.[0] ?? ''
      const alias = ALIASES[lang]
      const info = token.info
      if (alias !== undefined) token.info = info.replace(lang, alias)
      let html: string
      try {
        html = fence(...args)
      } finally {
        token.info = info
      }
      if (title !== undefined && title !== '') return html.replace(/<span class="lang">[^<]*<\/span>/, () => `<span class="lang">${md.utils.escapeHtml(title)}</span>`)
      if (alias !== undefined) return html.replace('<span class="lang">' + alias + '</span>', () => `<span class="lang">${md.utils.escapeHtml(lang)}</span>`)
      return html
    }
  }

  const open = md.renderer.rules['container_code-group_open']
  if (open) {
    md.renderer.rules['container_code-group_open'] = (...args) => {
      let seen = 0
      return open(...args)
        .replace('<div class="tabs">', '<div class="tabs" role="tablist">')
        .replace(/<input type="radio"/g, '<input tabindex="-1" aria-hidden="true" type="radio"')
        .replace(/<label data-title="([^"]*)" for="([^"]*)">([\s\S]*?)<\/label>/g, (_all, title: string, id: string, text: string) => {
          const selected = seen++ === 0
          return `<button type="button" role="tab" tabindex="${selected ? 0 : -1}" aria-selected="${selected}" data-title="${title}" data-for="${id}">${text}</button>`
        })
    }
  }
}
