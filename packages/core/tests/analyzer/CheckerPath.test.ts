import type * as ts from 'typescript';
import { describe, expect, it } from 'vitest';
import type { NodeRef, ProgramView, Semantics } from '../../src/compiler';
import { reservedNamesOf } from '../../src/analyzer/reservedNames';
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

describe('the checker path and the view path', () => {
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
    // The global of the other file and the library are in scope; the declarations of the other file are not main's.
    expect(names(symbols)).toEqual(expect.arrayContaining(['Repo', 'Used', 'local', 'registry', 'sharedGlobal', 'Symbol', 'Array']));
    for (const symbol of symbols) {
      const same = checkerSymbols.find((candidate) => candidate === symbol);
      expect(same, symbol.name).toBeDefined();
      expect(fromChecker.isDefaultLibSymbol(symbol), symbol.name).toBe(fromView.isDefaultLibSymbol(symbol));
    }
    expect(names(symbols.filter((symbol) => fromView.isDefaultLibSymbol(symbol))).slice(0, 3)).toEqual(expect.arrayContaining(['Array']));
    expect(fromChecker.isDefaultLibSymbol(symbols.find((symbol) => symbol.name === 'Symbol') as never)).toBe(true);
    expect(fromChecker.isDefaultLibSymbol(symbols.find((symbol) => symbol.name === 'sharedGlobal') as never)).toBe(false);
    expect([...fromChecker.namesInScope(at)].sort()).toEqual([...fromView.namesInScope(at)].sort());

    // The names the file reserves: its own declarations and its imports, not the global of another file, not the library.
    const reserved = [...reservedNamesOf(program.getSourceFile(MAIN) as ts.SourceFile, checker)].sort();
    expect(reserved).toEqual(['Repo', 'Used', 'local', 'registry']);
  });
});
