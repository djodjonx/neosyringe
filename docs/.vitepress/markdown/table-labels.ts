import type { MarkdownRenderer } from 'vitepress'

type Token = ReturnType<MarkdownRenderer['parse']>[number]

/**
 * The text a header cell shows: text, code, entities and backslash escapes (`text_special`: this rule runs before `text_join`
 * merges them into text), no markup, softbreaks as spaces. Links keep their text.
 */
function headerText(inline: Token | undefined): string {
  const parts = inline?.children ?? []
  return parts
    .map((part) => (part.type === 'text' || part.type === 'text_special' || part.type === 'code_inline' ? part.content : part.type === 'softbreak' ? ' ' : ''))
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Gives each body cell of a table a `data-l` attribute holding the text of its column header.
 * The theme stacks a row under 820 px and prints that label before the cell (`td::before`).
 * markdown-it escapes the attribute value. A column with an empty header has no label.
 * The token stream is flat (tables in a custom block, a list or a quote are in it too), so each table keeps its own headers.
 */
export function tableLabels(md: MarkdownRenderer): void {
  md.core.ruler.after('inline', 'table_labels', (state) => {
    const tables: string[][] = []
    let headers: string[] = []
    let column = 0
    let inHead = false
    const tokens = state.tokens
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i]!
      if (token.type === 'table_open') {
        tables.push((headers = []))
      } else if (token.type === 'table_close') {
        tables.pop()
        headers = tables[tables.length - 1] ?? []
      } else if (token.type === 'thead_open') inHead = true
      else if (token.type === 'thead_close') inHead = false
      else if (token.type === 'tr_open') column = 0
      else if (token.type === 'th_open' && inHead) headers.push(headerText(tokens[i + 1]))
      else if (token.type === 'td_open') {
        const label = headers[column]
        if (label) token.attrSet('data-l', label)
        column++
      }
    }
  })
}
