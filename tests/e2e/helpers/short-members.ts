const HEADER = /^[ \t]*(?:private[ \t]+|async[ \t]+)*([A-Za-z_$][\w$]*)\([^)\n]*\)(?:[ \t]*:[^{\n]+)?[ \t]*\{[ \t]*$/gm;

/**
 * The name of the member of the generated class whose body holds `new <className>(`. With `debug` off a member name holds no
 * token, so the member is told by what it builds. Works on the TypeScript text and on the JavaScript a bundler writes.
 */
export function memberBuilding(code: string, className: string): string | undefined {
  const at = code.search(new RegExp(`new (?:[\\w$]+\\.)*${className}\\(`));
  if (at < 0) return undefined;
  let found: string | undefined;
  for (const match of code.matchAll(HEADER)) {
    if (match.index === undefined || match.index > at) break;
    found = match[1];
  }
  return found;
}

/** The text of `new Name(...)`, parentheses balanced, so a later read of the same accessor in the file does not count. */
export function constructorCall(code: string, name: string): string {
  const marker = `new ${name}(`;
  const start = code.indexOf(marker);
  if (start < 0) return '';
  let depth = 0;
  for (let index = start + marker.length - 1; index < code.length; index += 1) {
    const char = code[index];
    if (char === '(') depth += 1;
    else if (char === ')') {
      depth -= 1;
      if (depth === 0) return code.slice(start, index + 1);
    }
  }
  return '';
}

/** True when `new <caller>(...)` in `code` reads the member that builds `<dependency>`: the caller is wired to it. */
export function wiresTo(code: string, caller: string, dependency: string): boolean {
  const member = memberBuilding(code, dependency);
  return member !== undefined && constructorCall(code, caller).includes(`this.${member}(`);
}
