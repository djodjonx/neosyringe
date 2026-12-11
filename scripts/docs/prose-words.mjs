// STUB, replaced by the real counter in the next commit: it lets the tests fail on their assertions.
export function proseLines(markdown) {
  return markdown.split('\n').map((text, index) => ({ line: index + 1, text }))
}

export function proseWords() {
  return 0
}
