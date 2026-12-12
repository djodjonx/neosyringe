import type { MarkdownRenderer } from 'vitepress'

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
      // VitePress removes the `[title]` from `info` before it renders the block: read it first.
      const title = /\[(.*)\]/.exec(tokens[index]!.info)?.[1]
      const html = fence(...args)
      if (title === undefined || title === '') return html
      return html.replace(/<span class="lang">[^<]*<\/span>/, () => `<span class="lang">${md.utils.escapeHtml(title)}</span>`)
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
