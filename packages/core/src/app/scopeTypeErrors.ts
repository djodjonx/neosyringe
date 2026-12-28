import path from 'node:path';
import type { NodeRef, ProgramView, SourceFileRef, TypeRef } from '../compiler';
import type { CompilerError } from '../compiler/view';
import { readText } from '../model/mappedFiles';

// `tsc` and `neosyringe-check build` check the types of the program they rewrite, where the `createScope` of a generated class
// takes string ids and the class has `resolve`. What the compiler says of a scope call is read on the source program, here.

/** An error of the compiler inside a scope call of a source file. */
export interface ScopeTypeError extends CompilerError {
  readonly file: string;
}

/** What the source program says of its scope calls. */
export interface ScopeTypes {
  readonly errors: readonly ScopeTypeError[];
  /**
   * By file name: the text of the file with each `@ts-expect-error` the source program uses on a scope call turned into the
   * directive that accepts a line with or without an error, at the same length, so every offset stays. The rewritten program has
   * no error there, so the first one would be reported as unused. A file with no such directive is not listed.
   */
  readonly ignored: ReadonlyMap<string, string>;
}

/** The members of a template. A bound scope has `createScope` only: its other members resolve. */
const TEMPLATE_CALLS = new Set(['createScope', 'resolve', 'resolveAll', 'resolveMany', 'initialize']);
const CALL_TEXT = /\b(createScope|resolve|resolveAll|resolveMany|initialize)\b/;
const EXPECTATION = '@ts-expect-error';
const IGNORE = '@ts-ignore'.padEnd(EXPECTATION.length);
const DIRECTIVE = /(?:\/\/\/?|\/\*+|^[ \t]*\*+)[ \t]*@ts-expect-error/gm;
/** `@ts-expect-error` that suppresses nothing. */
const UNUSED_EXPECTATION = 2578;
const DECLARATION_FILE = /\.d(\.[^./\\]+)?\.[cm]?ts$/;
/** The first character of a string, of a part of a template and of a regular expression. */
const LITERAL_START = /^['"`}/]/;

type Kind = 'template' | 'bound';

interface Position {
  readonly line: number;
  readonly character: number;
}

/** The source of a scope call, and what a directive cannot sit in: the literals of its file. */
interface FileFacts {
  readonly calls: { readonly from: Position; readonly to: Position }[];
  readonly literals: { readonly start: number; readonly end: number }[];
}

const before = (a: Position, b: Position): boolean => a.line < b.line || (a.line === b.line && a.character < b.character);

/** The name of the package that holds a file. */
function packageOf(file: string): unknown {
  for (let folder = path.posix.dirname(file.replace(/\\/g, '/')); ; folder = path.posix.dirname(folder)) {
    try {
      return (JSON.parse(readText(`${folder}/package.json`)) as { name?: unknown }).name;
    } catch {
      if (folder === path.posix.dirname(folder)) return undefined;
    }
  }
}

/** The name of the interface of NeoSyringe that declares a member, or `undefined` for a member that is not one of NeoSyringe. */
function neoOwnerOf(view: ProgramView, member: NodeRef): string | undefined {
  const { syntax } = view;
  const owner = syntax.parentOf(member);
  const name = owner === undefined ? undefined : syntax.nameOfDeclaration(owner);
  if (name === undefined || packageOf(syntax.fileNameOf(syntax.sourceFileOf(member))) !== '@djodjonx/neosyringe') return undefined;
  return syntax.textOf(name);
}

/**
 * Whether a type is a template or a bound scope of NeoSyringe, and which. It is told by the declaration of its `createScope`,
 * which the compiler also finds through the constraint of a type parameter and through the bases of an interface.
 */
function scopeKind(view: ProgramView, type: TypeRef): Kind | undefined {
  const { semantics } = view;
  const own = semantics.nonNullable(type);
  if (semantics.typeIs(own, 'union')) {
    const kinds = semantics.partsOf(own).map((part) => scopeKind(view, part));
    if (kinds.includes(undefined)) return undefined;
    return kinds.includes('bound') ? 'bound' : 'template';
  }
  const member = semantics.propertyOf(own, 'createScope');
  const owners = member === undefined ? [] : semantics.declarationsOf(member).map(({ node }) => neoOwnerOf(view, node));
  if (owners.includes('BoundCore')) return 'bound';
  return owners.includes('ContainerTemplate') ? 'template' : undefined;
}

/** True for `template.createScope(...)`, `template['resolve'](...)` and the other calls whose types the rewrite loses. */
function isScopeCall(view: ProgramView, call: NodeRef): boolean {
  const { syntax, semantics } = view;
  const callee = syntax.childOf(call, 'expression');
  if (callee === undefined) return false;
  const byName = syntax.is(callee, 'PropertyAccessExpression');
  if (!byName && !syntax.is(callee, 'ElementAccessExpression')) return false;
  const member = syntax.childOf(callee, byName ? 'name' : 'argumentExpression');
  const receiver = syntax.childOf(callee, 'expression');
  if (member === undefined || receiver === undefined || !(byName || syntax.isIn(member, 'StringLiteralLike'))) return false;
  const name = syntax.literalTextOf(member) ?? '';
  if (!TEMPLATE_CALLS.has(name)) return false;
  const kind = scopeKind(view, semantics.typeAt(receiver));
  return kind === 'template' || (kind === 'bound' && name === 'createScope');
}

function factsOf(view: ProgramView, file: SourceFileRef): FileFacts {
  const { syntax } = view;
  const facts: FileFacts = { calls: [], literals: [] };
  const visit = (node: NodeRef): void => {
    if (syntax.is(node, 'CallExpression') && isScopeCall(view, node)) {
      const { start, end } = syntax.spanOf(node);
      facts.calls.push({ from: syntax.positionOf(file, start), to: syntax.positionOf(file, end) });
    }
    let leaf = true;
    syntax.forEachChild(node, (child) => {
      leaf = false;
      visit(child);
    });
    if (leaf && LITERAL_START.test(syntax.textOf(node))) facts.literals.push(syntax.spanOf(node));
  };
  visit(view.rootOf(file));
  return facts;
}

/**
 * The text of a file with the directives the source program uses on a scope call replaced, or `undefined` when
 * it has none. A directive is used when the compiler does not report it, and it covers the first line under it that is neither
 * blank nor a `//` comment.
 */
function ignoredText(view: ProgramView, file: SourceFileRef, found: readonly CompilerError[], { calls, literals }: FileFacts): string | undefined {
  const { syntax } = view;
  const text = syntax.fullTextOf(file);
  const lines = text.split(/\r\n|\r|\n/);
  const lineOf = (offset: number): number => syntax.positionOf(file, offset).line;
  const used = [...text.matchAll(DIRECTIVE)].flatMap((match) => {
    const start = match.index + match[0].length - EXPECTATION.length;
    if (literals.some((literal) => start >= literal.start && start < literal.end)) return [];
    const line = lineOf(start);
    // An unused directive is reported where its comment starts.
    const opens = match[0].startsWith('//') ? line : lineOf(text.lastIndexOf('/*', start));
    if (found.some((error) => error.code === UNUSED_EXPECTATION && error.line >= opens && error.line <= line)) return [];
    const covered = lines.findIndex((other, index) => index > line && other.trim() !== '' && !other.trim().startsWith('//'));
    return calls.some(({ from, to }) => covered >= from.line && covered <= to.line) ? [start] : [];
  });
  if (used.length === 0) return undefined;
  return used.reduce((given, start) => `${given.slice(0, start)}${IGNORE}${given.slice(start + EXPECTATION.length)}`, text);
}

/**
 * The errors of the compiler inside the `createScope`, `resolve`, `resolveAll`, `resolveMany` and `initialize` calls on a template,
 * and the `createScope` calls on a bound scope. `view` is a view of the source program. No diagnostic is asked when no source file
 * names `scopeInputs`, nor for a file with no such call.
 */
export function checkScopeTypes(view: ProgramView): ScopeTypes {
  const errors: ScopeTypeError[] = [];
  const ignored = new Map<string, string>();
  const files = view.sourceFiles().filter((file) => !DECLARATION_FILE.test(view.syntax.fileNameOf(file)));
  if (!files.some((file) => /\bscopeInputs\b/.test(view.syntax.fullTextOf(file)))) return { errors, ignored };
  for (const file of files) {
    if (!CALL_TEXT.test(view.syntax.fullTextOf(file))) continue;
    const facts = factsOf(view, file);
    if (facts.calls.length === 0) continue;
    const name = view.syntax.fileNameOf(file);
    const found = view.compilerErrors?.(file) ?? [];
    for (const error of found) {
      if (facts.calls.some(({ from, to }) => !before(error, from) && before(error, to))) errors.push({ ...error, file: name });
    }
    const given = ignoredText(view, file, found, facts);
    if (given !== undefined) ignored.set(name, given);
  }
  return { errors, ignored };
}
