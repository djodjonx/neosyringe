import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { NodeRef, ProgramView } from '../../src/compiler';
import { FIXTURE_ROOT, loadClosedError, openClassic, openNative, type OpenView } from './open';
import { assertEveryOperation, fileNamed, identifiersNamed, observe, walk } from './observe';

interface Expected {
  readonly types: Record<string, { readonly text: string; readonly typeArguments: readonly string[] }>;
  readonly syntax: { readonly endOfFile: string };
  readonly symbols: Record<string, unknown>;
  readonly declarations: Record<string, unknown>;
  readonly scope: { readonly names: readonly string[]; readonly scopeSymbols: { readonly declared: readonly string[] } };
  readonly names: { readonly substitution: readonly { readonly is: boolean }[] };
}

/** The members of `export type <name> = 'a' | 'b'` in the port: every fact a binding must answer. */
function factsOf(name: 'SymbolFact' | 'TypeFact'): string[] {
  const text = readFileSync(path.join(import.meta.dirname, '..', '..', 'src', 'compiler', 'names.ts'), 'utf8');
  const declaration = new RegExp(`export type ${name} =([^;]*);`).exec(text)?.[1] ?? '';
  return [...declaration.matchAll(/'(\w+)'/g)].map((match) => match[1] ?? '');
}

// One expected-answers file for every binding. It was written from the classic binding, read by hand, and the native binding
// has to give the same answers on every line.
const expected: Expected = JSON.parse(readFileSync(path.join(import.meta.dirname, 'expected.json'), 'utf8'));

type Binding = 'classic' | 'native';
const BINDINGS: readonly Binding[] = ['classic', 'native'];

/** Opens the fixture project with each binding, runs `body`, and releases every view, snapshot and process, even on a failure. */
async function withViews(body: (views: Record<Binding, OpenView>) => void | Promise<void>): Promise<void> {
  const classic = await openClassic();
  try {
    const native = await openNative();
    try {
      await body({ classic, native });
    } finally {
      native.close();
    }
  } finally {
    classic.close();
  }
}

const SHAPES = [
  'tInterface', 'tGeneric', 'tNested', 'tUnion', 'tInlineUnion', 'tIntersection', 'tTuple', 'tReadonlyArray', 'tArrayGeneric',
  'tImportType', 'tQualified', 'tFunction', 'tLiteral', 'tAnonymous', 'tNotImported', 'tAlias', 'tClass',
] as const;

describe('compiler contract', () => {
  it('classic answers', async () => {
    const classic = await openClassic();
    try {
      assertEveryOperation(classic.view, 'classic');
      const answers = observe(classic.view, FIXTURE_ROOT);
      expect(answers).toEqual(expected);
      // alias, re-export, default export: the alias is a symbol of its own, and the class is reached through it.
      expect(answers.symbols['serviceAliased']).toEqual({ name: 'default', facts: ['class', 'value'] });
      expect(answers.syntax['endOfFile']).toBe('EndOfFileToken');
    } finally {
      classic.close();
    }
  });

  it('native answers', async () => {
    const native = await openNative();
    try {
      assertEveryOperation(native.view, 'native');
      const answers = observe(native.view, FIXTURE_ROOT);
      expect(answers).toEqual(expected);
      expect(answers.symbols['serviceAliased']).toEqual({ name: 'default', facts: ['class', 'value'] });
      expect(answers.syntax['endOfFile']).toBe('EndOfFileToken');
    } finally {
      native.close();
    }
  });

  it('type text equal', async () => {
    await withViews((views) => {
      const texts = (binding: Binding): Record<string, string> => {
        const types = observe(views[binding].view, FIXTURE_ROOT).types;
        return Object.fromEntries(SHAPES.map((shape) => [shape, String(Reflect.get(Reflect.get(types, shape) as object, 'text'))]));
      };
      const classic = texts('classic');
      expect(texts('native')).toEqual(classic);
      expect(classic).toEqual(Object.fromEntries(SHAPES.map((shape) => [shape, expected.types[shape]?.text])));
      expect(classic['tNested']).toBe('Repo<Repo<string>>');
      expect(classic['tInlineUnion']).toBe('string | undefined');
      expect(classic['tNotImported']).toBe('Repo<string>');
      // `typeArgumentsOf` a union is empty on both, and does not reach the native panic.
      for (const binding of BINDINGS) {
        const { semantics } = views[binding].view;
        const union = identifiersNamed(views[binding].view, fileNamed(views[binding].view, FIXTURE_ROOT, 'types'), 'tUnion')[0];
        expect(union).toBeDefined();
        expect(semantics.typeArgumentsOf(semantics.typeAt(union as NodeRef))).toEqual([]);
      }
    });
  });

  it('handles are equal', async () => {
    await withViews((views) => {
      for (const binding of BINDINGS) {
        const { view } = views[binding];
        const { semantics } = view;
        const types = fileNamed(view, FIXTURE_ROOT, 'types');
        const main = fileNamed(view, FIXTURE_ROOT, 'main');
        const repoType = identifiersNamed(view, types, 'tGeneric')[0] as NodeRef;
        expect(semantics.typeAt(repoType)).toBe(semantics.typeAt(repoType));
        const named = identifiersNamed(view, main, 'Repo')[0] as NodeRef;
        expect(semantics.symbolAt(named)).toBe(semantics.symbolAt(named));
        // The same class through two import paths gives one symbol once the alias is followed.
        const renamed = semantics.symbolAt(identifiersNamed(view, main, 'RenamedRepo')[0] as NodeRef);
        const direct = semantics.symbolAt(named);
        expect(renamed).toBeDefined();
        expect(renamed).not.toBe(direct);
        expect(semantics.aliasedSymbol(renamed as NonNullable<typeof renamed>)).toBe(semantics.aliasedSymbol(direct as NonNullable<typeof direct>));
        expect(view.sourceFile(`${FIXTURE_ROOT}/src/main.ts`)).toBe(view.sourceFile(`${FIXTURE_ROOT}/src/main.ts`));
      }
    });
  });

  /** Every identifier of the `main`, `types` and `lib` files of the fixture, in walk order: some name a symbol, some do not. */
  const identifiersOf = (view: ProgramView): NodeRef[] =>
    ['main', 'types', 'lib'].flatMap((name) => walk(view, fileNamed(view, FIXTURE_ROOT, name)).filter((node) => view.syntax.is(node, 'Identifier')));

  /**
   * Runs `body` with two views of each binding: `list` takes the list read, `singles` the one-by-one reads. A native view keeps what
   * it answered, so a single read on the view that took the list would hand back the list's own answer: the reference comes from
   * a view that never saw the list. The two views hold the same program, so the nodes of a walk have the same order.
   */
  async function withTwoViews(body: (list: Record<Binding, OpenView>, singles: Record<Binding, OpenView>) => void): Promise<void> {
    await withViews((list) => withViews((singles) => body(list, singles)));
  }

  /** What a symbol is, in text the two views share: its name and where it is declared. */
  const symbolText = (view: ProgramView, symbol: Parameters<ProgramView['semantics']['nameOf']>[0] | undefined): string => {
    if (symbol === undefined) return 'none';
    const where = view.semantics.declarationsOf(symbol).map(({ span }) => `${span.file}:${span.start}-${span.end}`);
    return `${view.semantics.nameOf(symbol)}@${where.join(',')}`;
  };

  it('grouped symbolsAt answers like symbolAt on both bindings', async () => {
    await withTwoViews((lists, singles) => {
      for (const binding of BINDINGS) {
        const { view } = lists[binding];
        const { semantics } = view;
        expect(typeof semantics.symbolsAt, `${binding} has symbolsAt`).toBe('function');
        // The calls of `main` name no symbol: they sit between the identifiers that do.
        const silent = (of: ProgramView): NodeRef[] => walk(of, fileNamed(of, FIXTURE_ROOT, 'main')).filter((node) => of.syntax.is(node, 'CallExpression'));
        const nodes = [...identifiersOf(view), ...silent(view)];
        const grouped = semantics.symbolsAt(nodes);
        expect(grouped, binding).toHaveLength(nodes.length);
        expect(grouped.filter((symbol) => symbol !== undefined).length, `${binding} names some symbols`).toBeGreaterThan(0);
        expect(grouped.some((symbol) => symbol === undefined), `${binding} leaves some nodes with no symbol`).toBe(true);
        // The reference: the single reads of the other view, node by node.
        const other = singles[binding].view;
        const reference = [...identifiersOf(other), ...silent(other)].map((node) => other.semantics.symbolAt(node));
        expect(grouped.map((symbol) => symbolText(view, symbol)), binding).toEqual(reference.map((symbol) => symbolText(other, symbol)));
        // On the view that took the list, the single read of a node gives the handle of the list.
        nodes.forEach((node, index) => expect(grouped[index], `${binding} node ${index}`).toBe(semantics.symbolAt(node)));
        expect(semantics.symbolsAt([]), binding).toEqual([]);
      }
    });
  });

  it('grouped typesAt answers like typeAt on both bindings', async () => {
    await withTwoViews((lists, singles) => {
      for (const binding of BINDINGS) {
        const { view } = lists[binding];
        const { semantics } = view;
        expect(typeof semantics.typesAt, `${binding} has typesAt`).toBe('function');
        const nodes = identifiersOf(view);
        const grouped = semantics.typesAt(nodes);
        expect(grouped, binding).toHaveLength(nodes.length);
        const other = singles[binding].view;
        const reference = identifiersOf(other).map((node) => other.semantics.typeAt(node));
        expect(grouped.map((type) => semantics.typeText(type)), binding).toEqual(reference.map((type) => other.semantics.typeText(type)));
        // The identifiers have several types: an answer out of order differs from the reference.
        expect(new Set(grouped.map((type) => semantics.typeText(type))).size, `${binding} reads several types`).toBeGreaterThan(3);
        nodes.forEach((node, index) => expect(grouped[index], `${binding} node ${index}`).toBe(semantics.typeAt(node)));
        expect(semantics.typesAt([]), binding).toEqual([]);
      }
    });
  });

  it('grouped typesOfSymbols answers like typeOfSymbol on both bindings', async () => {
    await withTwoViews((lists, singles) => {
      for (const binding of BINDINGS) {
        const { view } = lists[binding];
        const { semantics } = view;
        expect(typeof semantics.typesOfSymbols, `${binding} has typesOfSymbols`).toBe('function');
        const symbols = identifiersOf(view).flatMap((node) => semantics.symbolAt(node) ?? []);
        expect(symbols.length, `${binding} names some symbols`).toBeGreaterThan(0);
        const grouped = semantics.typesOfSymbols(symbols);
        expect(grouped, binding).toHaveLength(symbols.length);
        const other = singles[binding].view;
        const reference = identifiersOf(other)
          .flatMap((node) => other.semantics.symbolAt(node) ?? [])
          .map((symbol) => other.semantics.typeOfSymbol(symbol));
        expect(grouped.map((type) => semantics.typeText(type)), binding).toEqual(reference.map((type) => other.semantics.typeText(type)));
        expect(new Set(grouped.map((type) => semantics.typeText(type))).size, `${binding} reads several types`).toBeGreaterThan(3);
        symbols.forEach((symbol, index) => expect(grouped[index], `${binding} symbol ${index}`).toBe(semantics.typeOfSymbol(symbol)));
        expect(semantics.typesOfSymbols([]), binding).toEqual([]);
      }
    });
  });

  it('a closed view throws', async () => {
    const CompilerViewClosedError = await loadClosedError();
    await withViews((views) => {
      for (const binding of BINDINGS) {
        const { view } = views[binding];
        const node = identifiersNamed(view, fileNamed(view, FIXTURE_ROOT, 'main'), 'Repo')[0] as NodeRef;
        expect(view.semantics.symbolAt(node)).toBeDefined();
        view.close();
        for (const call of [() => view.semantics.symbolAt(node), () => view.syntax.kindOf(node), () => view.sourceFiles(), () => view.revision]) {
          expect(call).toThrow(CompilerViewClosedError);
          expect(call).toThrow(/closed/);
        }
        expect(() => view.close()).not.toThrow();
      }
    });
    // The opener disposes the snapshot behind the view: the native message `snapshot N not found` becomes the same error.
    const native = await openNative();
    try {
      const node = identifiersNamed(native.view, fileNamed(native.view, FIXTURE_ROOT, 'main'), 'Repo')[0] as NodeRef;
      native.disposeSnapshot();
      expect(() => native.view.semantics.symbolAt(node)).toThrow(CompilerViewClosedError);
      expect(() => native.view.semantics.symbolAt(node)).toThrow(/snapshot \d+ not found/);
    } finally {
      native.close();
    }
  });

  it('declarations carry nodes', async () => {
    await withViews((views) => {
      for (const binding of BINDINGS) {
        const { view } = views[binding];
        const { semantics, syntax } = view;
        const types = fileNamed(view, FIXTURE_ROOT, 'types');
        const repo = semantics.aliasedSymbol(semantics.symbolAt(identifiersNamed(view, types, 'Repo')[0] as NodeRef) as NonNullable<ReturnType<typeof semantics.symbolAt>>);
        const declarations = semantics.declarationsOf(repo);
        expect(declarations).toHaveLength(1);
        const [declaration] = declarations;
        // The node is the node of the file walk, not a copy: `===` holds, and the span is the span of that node.
        const walked = walk(view, fileNamed(view, FIXTURE_ROOT, 'lib'));
        expect(walked.filter((node) => node === declaration?.node)).toHaveLength(1);
        expect(declaration?.span).toEqual(syntax.spanOf(declaration?.node as NodeRef));
        expect(syntax.kindOf(declaration?.node as NodeRef)).toBe('ClassDeclaration');
        // `namesInScope` leaves out the default library; `isDefaultLibSymbol` is how the lib `Symbol` is found.
        const main = fileNamed(view, FIXTURE_ROOT, 'main');
        const names = semantics.namesInScope(identifiersNamed(view, main, 'registry')[0] as NodeRef);
        expect([...names].sort()).toEqual(expected.scope.names);
        expect([...names].filter((name) => ['Symbol', 'Array', 'Promise', 'Map'].includes(name))).toEqual([]);
        const lib = semantics.symbolAt(identifiersNamed(view, main, 'Symbol')[0] as NodeRef);
        expect(lib).toBeDefined();
        expect(semantics.isDefaultLibSymbol(lib as NonNullable<typeof lib>)).toBe(true);
        expect(semantics.isDefaultLibSymbol(repo)).toBe(false);
        // A declaration in the default library is a node too, and its span names a library file.
        const libDeclarations = semantics.declarationsOf(lib as NonNullable<typeof lib>);
        expect(libDeclarations.length).toBeGreaterThan(0);
        for (const item of libDeclarations) expect(syntax.spanOf(item.node)).toEqual(item.span);
      }
    });
  });

  it('spanOf starts at the token, not at the leading trivia', async () => {
    await withViews((views) => {
      for (const binding of BINDINGS) {
        const { view } = views[binding];
        const file = fileNamed(view, FIXTURE_ROOT, 'syntax');
        const text = readFileSync(`${FIXTURE_ROOT}/src/syntax.ts`, 'utf8');
        const derived = walk(view, file).find((node) => view.syntax.kindOf(node) === 'ClassDeclaration' && view.syntax.textOf(node).startsWith('export class Derived'));
        expect(derived, `${binding} finds the class Derived`).toBeDefined();
        const node = derived as NodeRef;
        // Two newlines sit between the end of `Base` and `export`: the node has leading trivia, so `pos` is not the start.
        expect(node.pos, `${binding} node has leading trivia`).toBeLessThan(text.indexOf('export class Derived'));
        const span = view.syntax.spanOf(node);
        expect(span.start, binding).toBe(text.indexOf('export class Derived'));
        expect(span.start, binding).toBeGreaterThan(node.pos);
        expect(span.end, binding).toBe(node.end);
      }
    });
  });

  it('both bindings name static members, decorators, static blocks and named exports', async () => {
    await withViews((views) => {
      for (const binding of BINDINGS) {
        const { syntax } = views[binding].view;
        const nodes = walk(views[binding].view, fileNamed(views[binding].view, FIXTURE_ROOT, 'syntax'));
        const tagged = nodes.find((node) => syntax.is(node, 'ClassDeclaration') && syntax.literalTextOf(syntax.childOf(node, 'name') ?? node) === 'Tagged');
        expect(tagged, `${binding} finds the class Tagged`).toBeDefined();
        const members = syntax.childrenOf(tagged as NodeRef, 'members');
        expect(members.map((member) => syntax.kindOf(member)), binding).toEqual(['PropertyDeclaration', 'ClassStaticBlockDeclaration', 'PropertyDeclaration']);
        expect(() => members.map((member) => syntax.hasModifier(member, 'static')), binding).not.toThrow();
        expect(members.map((member) => syntax.hasModifier(member, 'static')), binding).toEqual([true, false, false]);
        expect(members.map((member) => syntax.hasModifier(member, 'decorator')), binding).toEqual([false, false, true]);
        expect(nodes.filter((node) => syntax.is(node, 'NamedExports')), binding).toHaveLength(1);
      }
    });
  });

  it('fullTextOf keeps the leading trivia that textOf drops', async () => {
    await withViews((views) => {
      for (const binding of BINDINGS) {
        const { view } = views[binding];
        const { syntax } = view;
        const source = readFileSync(`${FIXTURE_ROOT}/src/trivia.ts`, 'utf8');
        const file = view.sourceFile(`${FIXTURE_ROOT}/src/trivia.ts`);
        expect(file, `${binding} opens trivia.ts`).toBeDefined();
        expect(syntax.fullTextOf(file as NonNullable<typeof file>), binding).toBe(source);
        // `textOf` and `spanOf` of the file start at the first token: offsets of the port index into the full text.
        expect(syntax.textOf(file as NonNullable<typeof file>), binding).toBe(source.slice(source.indexOf('export')));
        expect(syntax.spanOf(file as NonNullable<typeof file>).start, binding).toBe(source.indexOf('export'));
      }
    });
  });

  it('scopeSymbols and every fact have a case', async () => {
    await withViews((views) => {
      for (const binding of BINDINGS) {
        const { view } = views[binding];
        assertEveryOperation(view, binding);
        // The symbols in scope at one place: the library ones are there, the declared ones are the names `namesInScope` gives,
        // and a global that another file declares is read as a symbol of that file.
        const answers = observe(view, FIXTURE_ROOT).scope['scopeSymbols'] as { declared: string[] };
        expect(answers, binding).toEqual(expected.scope.scopeSymbols);
        expect(answers.declared, binding).toEqual(expected.scope.names);
      }
    });
    // Every symbol fact and every type fact is true on at least one stored answer, and the stored answers are the two bindings'.
    const symbolFacts = new Set(Object.values(expected.symbols).flatMap((symbol) => ((symbol as { facts?: string[] } | null)?.facts ?? [])));
    const typeFacts = new Set<string>();
    for (const [label, type] of Object.entries(expected.types)) {
      if (label === 'extra') {
        for (const facts of Object.values((type as unknown as { factTypes: Record<string, string[]> }).factTypes)) for (const fact of facts) typeFacts.add(fact);
      } else {
        for (const fact of (type as unknown as { facts: string[] }).facts) typeFacts.add(fact);
      }
    }
    if (expected.names.substitution.some((entry) => entry.is)) typeFacts.add('substitution');
    expect(factsOf('SymbolFact').filter((fact) => !symbolFacts.has(fact))).toEqual([]);
    expect(factsOf('TypeFact').filter((fact) => !typeFacts.has(fact))).toEqual([]);
    expect(factsOf('SymbolFact')).toHaveLength(7);
    expect(factsOf('TypeFact')).toHaveLength(27);
  });

  it('a missing operation is named', async () => {
    const native = await openNative();
    try {
      expect(() => assertEveryOperation(native.view, 'native')).not.toThrow();
      const { typeText: _removed, ...semantics } = native.view.semantics;
      const without: ProgramView = { ...native.view, semantics: semantics as ProgramView['semantics'] };
      expect(() => assertEveryOperation(without, 'native')).toThrow('semantics.typeText');
      expect(() => assertEveryOperation(without, 'native')).toThrow(/native binding has no operation/);
    } finally {
      native.close();
    }
  });
});
