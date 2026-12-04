export function containerCallOffsets(text: string): number[] {
  const pattern =
    /\/\/[^\n]*|\/\*[\s\S]*?\*\/|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`|\bdefineBuilderConfig\s*(?:<[^>()]*>)?\s*\(/g;
  const offsets: number[] = [];
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    if (match[0].startsWith('defineBuilderConfig')) offsets.push(match.index);
  }
  return offsets;
}
