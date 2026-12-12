import type { MarkdownOptions } from 'vitepress'

/** A Shiki transformer of the VitePress markdown options. */
type Transformer = NonNullable<MarkdownOptions['codeTransformers']>[number]

/** The languages that have no grammar: no scope, so no break point (the browser still breaks a long word). */
const PLAIN = new Set(['text', 'txt', 'plaintext', 'plain', 'ansi'])

/** A tab counts for 2 columns of indent. */
const TAB = 2

/** The width of a leading run of spaces and tabs, in columns. */
function indentOf(whitespace: string): number {
  let width = 0
  for (const char of whitespace) width += char === '\t' ? TAB : 1
  return width
}

/**
 * Whether a scope chain (outermost first) is inside a string or a comment. The chain is the TextMate one of the Shiki
 * grammar of the block, so `#` in shell and yaml, `//` in ts and the keys and values of json are each decided by their own
 * grammar, not by a lexer written here. A `${...}` of a template string is code again.
 */
function inText(scopes: readonly string[]): boolean {
  let text = false
  for (const scope of scopes) {
    if (/^(string|comment|markup\.inline\.raw|support\.type\.property-name|punctuation\.definition\.string|punctuation\.definition\.comment)/.test(scope)) text = true
    else if (scope.startsWith('meta.template.expression')) text = false
  }
  return text
}

/** A dot that is not a member access: the point of a number (`1.5`), a spread or a rest (`...args`). */
function inDotLiteral(scopes: readonly string[]): boolean {
  return scopes.some((scope) => /^(constant\.numeric|keyword\.operator\.(spread|rest))/.test(scope))
}

/** Where a line may break: after one of these. */
const BREAK_AFTER = new Set(['.', '(', ','])

/**
 * The code line of DESIGN.md "Code block", as a Shiki transformer.
 *
 * - Each `.line` is a block that wraps under its own indent: `padding-left:calc((indent + 2) * 1ch)` and `text-indent:-2ch`.
 *   The leading whitespace stays in the text (a copy reads it) inside a zero width `.in` span, so the padding alone sets the
 *   indent. The unit of the indent is one column per space, 2 per tab.
 * - A `<wbr>` follows each `.`, `(` and `,` that the grammar does not scope as a string, a comment, a property name of json,
 *   or (for the dot) a number or a spread. None at the end of a line. A block with no grammar (`text`) has none.
 */
export const codeLines: Transformer = {
  name: 'neo:code-lines',
  preprocess(_code, options) {
    // The token scopes decide what is a string or a comment (see `inText`).
    // The option is read by Shiki after the preprocess hooks; its type is not on the hast options.
    ;(options as { includeExplanation?: boolean }).includeExplanation = true
  },
  span(node, _line, _col, _lineNode, token) {
    if (PLAIN.has(String(this.options.lang)) || token.explanation === undefined) return
    const text = token.content
    const eligible: boolean[] = []
    for (const part of token.explanation) {
      const scopes = part.scopes.map((scope) => scope.scopeName)
      const code = !inText(scopes)
      const dotted = !inDotLiteral(scopes)
      for (const char of part.content) eligible.push(code && (char !== '.' || dotted))
    }
    if (eligible.length !== text.length) return
    const children: (typeof node.children)[number][] = []
    let from = 0
    for (let at = 0; at < text.length; at++) {
      if (!BREAK_AFTER.has(text[at]!) || !eligible[at]) continue
      children.push({ type: 'text', value: text.slice(from, at + 1) })
      children.push({ type: 'element', tagName: 'wbr', properties: {}, children: [] })
      from = at + 1
    }
    if (children.length === 0) return
    if (from < text.length) children.push({ type: 'text', value: text.slice(from) })
    node.children = children
  },
  line(node) {
    const first = node.children.find((child) => child.type === 'element')
    const lead = first?.type === 'element' ? first.children[0] : undefined
    let indent = 0
    if (first?.type === 'element' && lead?.type === 'text') {
      const whitespace = /^[ \t]*/.exec(lead.value)?.[0] ?? ''
      if (whitespace !== '') {
        indent = indentOf(whitespace)
        const rest = lead.value.slice(whitespace.length)
        first.children = [
          { type: 'element', tagName: 'span', properties: { class: 'in' }, children: [{ type: 'text', value: whitespace }] },
          ...(rest === '' ? [] : [{ type: 'text' as const, value: rest }]),
          ...first.children.slice(1),
        ]
      }
    }
    // The break after the last character of a line leads nowhere.
    const last = node.children[node.children.length - 1]
    if (last?.type === 'element') {
      const tail = last.children[last.children.length - 1]
      if (tail?.type === 'element' && tail.tagName === 'wbr') last.children.pop()
    }
    node.properties.style = `padding-left:calc(${indent + 2}*1ch);text-indent:-2ch`
  },
}
