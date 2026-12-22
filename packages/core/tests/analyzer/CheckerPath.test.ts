import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';
import type { NodeRef, ProgramView, Semantics } from '../../src/compiler';
import { reservedNamesOf } from '../../src/analyzer/reservedNames';
import { canonicalDescriptorWith } from '../../src/analyzer/shared/tokenDescriptor';
import { TSContext } from '../../src/TSContext';
import { captureRoot, memoryProgram } from '../helpers/memoryModules';

// A checker is read through `TSContext.semantics(checker)`, a program through `TSContext.view(program).semantics`. On one program the two
// paths answer alike, and a global that another file of the program declares is not a name the file reserves.

const MAIN = captureRoot('main.ts');
const OTHER = captureRoot('other.ts');
const SOURCE = [
  "import { Repo } from './repo';",
  'const local = 1;',
  'export class Used { constructor(readonly repo: Repo) {} }',
  'export const registry = { local, Used };',
  '',
].join('\n');

const FILES = new Map([
  [MAIN, SOURCE],
  [captureRoot('repo.ts'), 'export class Repo {}\n'],
  // A script: its declaration is global to every file of the program.
  [OTHER, 'declare const sharedGlobal: number;\n'],
]);

type ViewOf = (program: ts.Program) => ProgramView;
type SemanticsOf = (checker: ts.TypeChecker) => Semantics;
type Scoped = Semantics & { scopeSymbols(at: NodeRef): readonly { readonly name: string }[] };

function entries(): { viewOf: ViewOf; semanticsOf: SemanticsOf } {
  const view: unknown = Reflect.get(TSContext, 'view');
  const semantics: unknown = Reflect.get(TSContext, 'semantics');
  expect(typeof view, 'TSContext.view').toBe('function');
  expect(typeof semantics, 'TSContext.semantics').toBe('function');
  return {
    viewOf: (program) => (view as ViewOf).call(TSContext, program),
    semanticsOf: (checker) => (semantics as SemanticsOf).call(TSContext, checker),
  };
}

/** The identifier `registry` of main.ts: a place whose scope holds the globals of the program. */
function registry(view: ProgramView): NodeRef {
  const file = view.sourceFile(MAIN);
  if (file === undefined) throw new Error('the program holds main.ts');
  const found: NodeRef[] = [];
  const visit = (node: NodeRef): void => {
    if (view.syntax.is(node, 'Identifier') && view.syntax.literalTextOf(node) === 'registry') found.push(node);
    view.syntax.forEachChild(node, visit);
  };
  visit(view.rootOf(file));
  const [first] = found;
  if (first === undefined) throw new Error('main.ts names registry');
  return first;
}

/** The name `name` of a `declare const name: T;` or of an `interface name` in `file`. */
function named(view: ProgramView, file: string, name: string): NodeRef {
  const found: NodeRef[] = [];
  const visit = (node: NodeRef): void => {
    if (view.syntax.is(node, 'Identifier') && view.syntax.literalTextOf(node) === name) found.push(node);
    view.syntax.forEachChild(node, visit);
  };
  const source = view.sourceFile(file);
  if (source === undefined) throw new Error(`the program holds ${file}`);
  visit(view.rootOf(source));
  const [first] = found;
  if (first === undefined) throw new Error(`${file} names ${name}`);
  return first;
}

describe('the checker path and the view path', () => {
  it('checker and view label only compiler libraries lib/', () => {
    const { viewOf, semanticsOf } = entries();
    const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'checker-path-lib-')));
    try {
      const write = (name: string, text: string): string => {
        const file = path.join(root, name).split(path.sep).join('/');
        writeFileSync(file, text);
        return file;
      };
      const options: ts.CompilerOptions = { target: ts.ScriptTarget.ES2022, lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'], types: [], noEmit: true };
      const main = write('main.ts', 'declare const target: EventTarget;\n');
      // Named like a library file, with the directive of the library files. It drops the default libraries, so it has its own program.
      const own = write('lib.app.d.ts', '/// <reference no-default-lib="true"/>\ndeclare const own: Foo;\ninterface Foo { foo(): string; }\n');

      for (const [file, constant, label] of [
        [main, 'target', 'v1|named|lib/lib.dom.d.ts|EventTarget|'],
        [own, 'own', 'v1|named|lib.app.d.ts|Foo|'],
      ] as const) {
        const program = ts.createProgram([file], options);
        const view = viewOf(program);
        const at = named(view, file, constant);
        for (const [route, semantics] of [['view', view.semantics], ['checker', semanticsOf(program.getTypeChecker())]] as const) {
          const isDefaultLibFile = Reflect.get(semantics, 'isDefaultLibFile') as (node: NodeRef) => boolean;
          expect(typeof isDefaultLibFile, `${route}: isDefaultLibFile`).toBe('function');
          const type = semantics.typeAt(at);
          const symbol = semantics.symbolOfType(type);
          if (symbol === undefined) throw new Error(`${constant} has a symbol`);
          const answers = semantics.declarationsOf(symbol).map((declaration) => isDefaultLibFile(declaration.node));
          expect(answers.length, `${route}: ${constant} has a declaration`).toBeGreaterThan(0);
          expect([...new Set(answers)], `${route}: ${constant}`).toEqual([file === main]);
          expect(canonicalDescriptorWith(TSContext.syntax(), semantics, type, root), `${route}: ${constant}`).toBe(label);
        }
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('checker path and view path answer the same', () => {
    const { viewOf, semanticsOf } = entries();
    const program = memoryProgram(FILES);
    const checker = program.getTypeChecker();
    const view = viewOf(program);
    expect(viewOf(program), 'a program has one view').toBe(view);
    const fromChecker = semanticsOf(checker) as Scoped;
    expect(semanticsOf(checker), 'a checker has one semantics').toBe(fromChecker);
    const fromView = view.semantics as Scoped;

    const at = registry(view);
    const symbols = fromView.scopeSymbols(at);
    const checkerSymbols = fromChecker.scopeSymbols(at);
    const names = (list: readonly { readonly name: string }[]): string[] => list.map((symbol) => symbol.name).sort();
    expect(names(checkerSymbols)).toEqual(names(symbols));
    // The global of the other file is in scope; the declarations of the other file are not main's. (This program holds no library.)
    expect(names(symbols)).toEqual(expect.arrayContaining(['Repo', 'Used', 'local', 'registry', 'sharedGlobal']));
    for (const symbol of symbols) {
      const same = checkerSymbols.find((candidate) => candidate === symbol);
      expect(same, symbol.name).toBeDefined();
      expect(fromChecker.isDefaultLibSymbol(symbol), symbol.name).toBe(fromView.isDefaultLibSymbol(symbol));
    }
    expect(fromChecker.isDefaultLibSymbol(symbols.find((symbol) => symbol.name === 'sharedGlobal') as never)).toBe(false);
    expect([...fromChecker.namesInScope(at)].sort()).toEqual([...fromView.namesInScope(at)].sort());

    // The names the file reserves: its own declarations and its imports, not the global of another file, not the library.
    const reserved = [...reservedNamesOf(program.getSourceFile(MAIN) as ts.SourceFile, checker)].sort();
    expect(reserved).toEqual(['Repo', 'Used', 'local', 'registry']);
  });
});
