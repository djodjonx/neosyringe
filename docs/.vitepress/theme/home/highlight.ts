/** A piece of a code line and the class of its colour (`k` keyword, `s` string, `c` comment, `t` type, empty for plain text). */
export interface Token {
  cls: '' | 'k' | 's' | 'c' | 't'
  text: string
}

const KEYWORDS = new Set(['import', 'export', 'from', 'const', 'type', 'new', 'class', 'interface', 'return', 'implements'])
const PIECE = /(\/\/.*$)|('(?:[^'\\]|\\.)*')|([A-Za-z_$][\w$]*)|(\s+)|([^\sA-Za-z_$'/]+|\/)/g

/** Splits one line of TypeScript into coloured pieces: comments, strings, keywords and capitalised names (types). */
export function tokenize(line: string): Token[] {
  const tokens: Token[] = []
  const push = (cls: Token['cls'], text: string) => {
    const last = tokens[tokens.length - 1]
    if (last && last.cls === cls) last.text += text
    else tokens.push({ cls, text })
  }
  for (const match of line.matchAll(PIECE)) {
    const [text, comment, string, word] = match
    if (comment) push('c', text)
    else if (string) push('s', text)
    else if (word) push(KEYWORDS.has(word) ? 'k' : /^[A-Z]/.test(word) ? 't' : '', text)
    else push('', text)
  }
  return tokens
}

/** The number of leading spaces of a line: the hanging indent of a wrapped line. */
export function indentOf(line: string): number {
  return line.length - line.trimStart().length
}
