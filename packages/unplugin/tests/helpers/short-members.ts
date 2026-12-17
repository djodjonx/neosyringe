import { memberKindOf } from '@djodjonx/neosyringe-core/generator';

export { memberKindOf };

const HEADER = /^[ \t]*(?:private[ \t]+|async[ \t]+)*([A-Za-z_$][\w$]*)\([^)\n]*\)(?:[ \t]*:[^{\n]+)?[ \t]*\{[ \t]*$/gm;

/**
 * The name of the member of the generated class whose body holds `new <className>(`: with debug off a member name holds no
 * token, so the member is told by what it builds. Works on the TypeScript text and on the JavaScript a bundler hands on.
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
