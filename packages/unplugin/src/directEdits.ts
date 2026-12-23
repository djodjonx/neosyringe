import { statSync } from 'node:fs';
import * as path from 'node:path';
import { bindingOf } from './compilerBinding';
import { applyMappedEdits, type MappedEdit } from './text/edits';

/**
 * What the `register` entry asks of the generated code, which no bundler reads after it. Neither Deno nor Node guesses an
 * extension, so a relative import takes the one of the file on disk. Node only strips the types, so a generated constructor
 * holds no parameter property. The copies of an edit are user text: they never change, they only move.
 */

export type DirectHost = 'deno' | 'node';

type Parsed = ReturnType<ReturnType<typeof bindingOf>['parseFile']>;
type Syntax = Parsed['syntax'];
type Node = Parsed['root'];

const EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts'];

const PROPERTY_MODIFIERS = new Set(['private', 'public', 'protected', 'readonly', 'override']);

function isFile(file: string): boolean {
  return statSync(file, { throwIfNoEntry: false })?.isFile() === true;
}

/** The extension a relative import of `directory` lacks, inserted before the closing quote. */
function extensionChanges(syntax: Syntax, node: Node, directory: string): MappedEdit[] {
  if (!syntax.is(node, 'ImportDeclaration')) return [];
  const specifier = syntax.childOf(node, 'moduleSpecifier');
  if (specifier === undefined) return [];
  const written = syntax.literalTextOf(specifier);
  if (written === undefined || !/^\.\.?\//.test(written)) return [];
  const target = path.resolve(directory, written);
  if (isFile(target)) return [];
  const extension = EXTENSIONS.find((candidate) => isFile(`${target}${candidate}`));
  if (extension === undefined) return [];
  const at = syntax.spanOf(specifier).end - 1;
  return [{ start: at, end: at, text: extension }];
}

/** Where the assignments of a constructor body go: after its `super(...)`, else first. */
function assignmentPlace(syntax: Syntax, body: Node): { at: number; separator: string } {
  for (const statement of syntax.childrenOf(body, 'statements')) {
    const call = syntax.childOf(statement, 'expression');
    if (call === undefined || !syntax.is(call, 'CallExpression')) continue;
    const callee = syntax.childOf(call, 'expression');
    if (callee === undefined || syntax.textOf(callee) !== 'super') continue;
    return { at: syntax.spanOf(statement).end, separator: syntax.textOf(statement).endsWith(';') ? '' : ';' };
  }
  return { at: syntax.spanOf(body).start + 1, separator: '' };
}

/** Each parameter property of a constructor becomes a field before it and an assignment in its body. */
function constructorChanges(syntax: Syntax, node: Node): MappedEdit[] {
  if (!syntax.is(node, 'Constructor')) return [];
  const body = syntax.childOf(node, 'body');
  if (body === undefined) return [];
  const changes: MappedEdit[] = [];
  const fields: string[] = [];
  const assignments: string[] = [];
  for (const parameter of syntax.childrenOf(node, 'parameters')) {
    const modifiers = syntax.childrenOf(parameter, 'modifiers');
    const [first] = modifiers;
    const name = syntax.childOf(parameter, 'name');
    const written = modifiers.map((modifier) => syntax.textOf(modifier));
    if (first === undefined || name === undefined || !written.some((modifier) => PROPERTY_MODIFIERS.has(modifier))) continue;
    const text = syntax.textOf(name);
    const optional = syntax.childOf(parameter, 'questionToken') === undefined ? '' : '?';
    const type = syntax.childOf(parameter, 'type');
    fields.push(`${written.join(' ')} ${text}${optional}${type === undefined ? '' : `: ${syntax.textOf(type)}`};`);
    assignments.push(`this.${text} = ${text};`);
    changes.push({ start: syntax.spanOf(first).start, end: syntax.spanOf(name).start, text: '' });
  }
  if (fields.length === 0) return [];
  const before = syntax.spanOf(node).start;
  const { at, separator } = assignmentPlace(syntax, body);
  changes.push({ start: before, end: before, text: `${fields.join(' ')}\n  ` }, { start: at, end: at, text: `${separator} ${assignments.join(' ')} ` });
  return changes;
}

/** What changes in the text of one edit, the copies left out. */
function changesOf(edit: MappedEdit, file: string, host: DirectHost): MappedEdit[] {
  const { syntax, root } = bindingOf().parseFile(file.endsWith('.tsx') ? 'neo-edit.tsx' : 'neo-edit.ts', edit.text);
  const directory = path.dirname(file);
  const changes: MappedEdit[] = [];
  const visit = (node: Node): void => {
    changes.push(...extensionChanges(syntax, node, directory));
    if (host === 'node') changes.push(...constructorChanges(syntax, node));
    syntax.forEachChild(node, visit);
  };
  visit(root);
  const copies = edit.copies ?? [];
  return changes.filter(({ start, end }) => !copies.some((copy) => start < copy.gen + copy.length && end > copy.gen));
}

/** The edit with the changes of the entry, or the edit itself when there are none. */
function directEdit(edit: MappedEdit, file: string, host: DirectHost): MappedEdit {
  const changes = changesOf(edit, file, host);
  if (changes.length === 0) return edit;
  const { code } = applyMappedEdits(edit.text, changes, file);
  const copies = edit.copies?.map((copy) => {
    let gen = copy.gen;
    for (const change of changes) if (change.end <= copy.gen) gen += change.text.length - (change.end - change.start);
    return { ...copy, gen };
  });
  return { ...edit, text: code, ...(copies === undefined ? {} : { copies }) };
}

export function directEdits(edits: readonly MappedEdit[], file: string, host: DirectHost): MappedEdit[] {
  return edits.map((edit) => directEdit(edit, file, host));
}
