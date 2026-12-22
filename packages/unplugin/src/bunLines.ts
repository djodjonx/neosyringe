import { bindingOf } from './compilerBinding';
import type { MappedEdit } from './text/edits';

/**
 * Bun takes the text a plugin returns as the source: it reads no source map of a plugin. So on Bun an edit keeps the number of
 * line breaks of the text it replaces, and every line of the user file stays at its number. A text with more breaks is printed
 * on one line by the transpiler of the Bun that runs the build. When that print would change a value, the text stays as it is:
 * a value wins over a line.
 */

const LINE_BREAK = /\r\n|[\r\n\u2028\u2029]/g;

const breaksIn = (text: string): number => text.match(LINE_BREAK)?.length ?? 0;

interface TranspilerHost {
  Transpiler: new (options: object) => { transformSync(code: string): string };
}

/** `Bun`, read from `globalThis`: the package has no Bun types. */
function isTranspilerHost(value: unknown): value is TranspilerHost {
  return typeof value === 'object' && value !== null && 'Transpiler' in value && typeof value.Transpiler === 'function';
}

/** Names the transpiler would replace: the bundler decides them, as it does in the rest of the file. */
const KEPT_NAMES = ['process.env.NODE_ENV', 'process.env.BUN_ENV', 'process.browser'];

/** The transpiler drops comments: the PURE comment of a generated instantiation goes through it as an expression. */
const PURE = '/* @__PURE__ */ ';
const PURE_MARK = '"@__NEO_PURE__"+';

/** The JSX factory given to the transpiler: a print that holds it has lowered JSX, and the factory of the user is lost. */
const JSX_MARK = '__neoJsx';

/**
 * The transpiler drops the `new` of these when it takes them for the globals: the file may declare a class of that name outside
 * the printed text. Declared in front of the text, they keep their `new`.
 */
const BOUND = 'var AggregateError,Array,Error,EvalError,Function,Object,RangeError,ReferenceError,SyntaxError,TypeError,URIError;';

/** Declarations the transpiler writes in front of a text that reads these names: the bundler provides them itself. */
const INJECTED = /^(?:var (?:__dirname=""|__filename="input\.ts")(?:,__filename="input\.ts")?;|var ?\{require\}=import\.meta;)+/;

/**
 * What a one-line print cannot hold: a runtime helper (`bun:wrap`), lowered JSX, and a legal comment, which the transpiler
 * keeps with its line break.
 */
const UNPRINTABLE = new RegExp(`bun:wrap|${JSX_MARK}|//!|/\\*!`);

/** A tagged template reads its raw text: a break in one cannot be written as an escape. */
function breaksATaggedTemplate(text: string, tsx: boolean): boolean {
  if (!text.includes('`')) return false;
  const { syntax, root } = bindingOf().parseFile(tsx ? 'neo-edit.tsx' : 'neo-edit.ts', text);
  let found = false;
  const visit = (node: typeof root): void => {
    if (found) return;
    if (syntax.is(node, 'TaggedTemplateExpression') && breaksIn(syntax.textOf(node)) > 0) found = true;
    else syntax.forEachChild(node, visit);
  };
  visit(root);
  return found;
}

/**
 * A raw line break of a print with no comment is inside a template literal: it is written as its escape. A line continuation
 * stands for nothing, and goes.
 */
function escapeBreaks(printed: string): string {
  return printed.replace(/(\\*)(\r\n|[\r\n\u2028\u2029])/g, (_match, slashes: string, found: string) => {
    if (slashes.length % 2 === 1) return slashes.slice(1);
    if (found === '\u2028') return `${slashes}\\u2028`;
    return found === '\u2029' ? `${slashes}\\u2029` : `${slashes}\\n`;
  });
}

/** `text` on one line, or `undefined` when no print of it keeps its values. */
function printedOnOneLine(text: string, tsx: boolean): string | undefined {
  const bun: unknown = Reflect.get(globalThis, 'Bun');
  if (!isTranspilerHost(bun) || breaksATaggedTemplate(text, tsx)) return undefined;
  const at = text.lastIndexOf(`${PURE}new `);
  const marked = at < 0 ? text : `${text.slice(0, at)}${PURE_MARK}${text.slice(at + PURE.length)}`;
  const transpiler = new bun.Transpiler({
    loader: tsx ? 'tsx' : 'ts',
    target: 'bun',
    minifyWhitespace: true,
    deadCodeElimination: false,
    trimUnusedImports: false,
    define: Object.fromEntries(KEPT_NAMES.map((name) => [name, name])),
    ...(tsx ? { tsconfig: { compilerOptions: { jsx: 'react', jsxFactory: JSX_MARK, jsxFragmentFactory: JSX_MARK } } } : {}),
  });
  let printed: string;
  try {
    printed = transpiler.transformSync(`${BOUND}${marked}`).trimEnd().replace(INJECTED, '');
  } catch {
    // A text that does not parse on its own, such as a `yield` of the generator around the container.
    return undefined;
  }
  // The added declaration must come out as it went in: left in the module, it would shadow the globals.
  if (!printed.startsWith(BOUND) || UNPRINTABLE.test(printed)) return undefined;
  return escapeBreaks(printed.slice(BOUND.length).replace(PURE_MARK, PURE));
}

/**
 * A break in front of `as`, `satisfies` or a non-null `!` would end the expression there. A container call is the whole value of
 * its statement: only a use-site expression can be followed by one, and it takes its breaks inside parentheses.
 */
const ON_THE_SAME_LINE = /^[ \t]*(?:as\b|satisfies\b|!(?!=))/;

/** The edit with the line breaks of the text it replaces, or as it is when its values would not be kept. */
function keptEdit(code: string, edit: MappedEdit, tsx: boolean): MappedEdit {
  const replaced = breaksIn(code.slice(edit.start, edit.end));
  const own = breaksIn(edit.text);
  if (own === replaced) return edit;
  let text = edit.text;
  if (own > replaced) {
    const printed = printedOnOneLine(edit.text, tsx);
    if (printed === undefined) return edit;
    // What follows a replaced range continues it (`, next = 1`, `.method()`): no `;` is added between them.
    text = edit.end > edit.start && !edit.text.trimEnd().endsWith(';') ? printed.replace(/;$/, '') : printed;
  }
  const breaks = '\n'.repeat(replaced - breaksIn(text));
  const inParentheses = breaks !== '' && ON_THE_SAME_LINE.test(code.slice(edit.end));
  // The breaks go after the text: it starts on the line of what it replaces. The copies are dropped, they point into the text
  // that was: Bun reads no map, and the rest of the file stays mapped.
  return { start: edit.start, end: edit.end, text: inParentheses ? `(${text}${breaks})` : `${text}${breaks}` };
}

export function keepLines(code: string, edits: readonly MappedEdit[], fileName: string): MappedEdit[] {
  const tsx = fileName.endsWith('.tsx');
  return edits.map((edit) => keptEdit(code, edit, tsx));
}
