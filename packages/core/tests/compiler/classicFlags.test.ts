import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';
import type { ProgramView, SymbolFact, TypeFact } from '../../src/compiler';
import { guarded } from '../../src/bindings/shared/guard';
import { createClassicBinding } from '../../src/bindings/typescript-classic';
import { createVirtualProgram } from '../helpers/createVirtualProgram';

const SOURCE = [
  'export class Base {}',
  'export namespace NS { export class Thing {} }',
  'import Alias = NS.Thing;',
  'export const pair: [Base, Base?] = [new Base()];',
  'export const list: Array<Base> = [];',
  'export const alias: Alias = new Alias();',
  '',
].join('\n');

const ENUMS = ['SymbolFlags', 'TypeFlags', 'ObjectFlags', 'ElementFlags', 'TypeFormatFlags'] as const;
type Enum = (typeof ENUMS)[number];

const SYMBOL_FACTS: SymbolFact[] = ['alias', 'class', 'enum', 'enumMember', 'namespaceModule', 'value', 'valueModule'];
const TYPE_FACTS: TypeFact[] = [
  'any', 'array', 'bigint', 'bigintLiteral', 'boolean', 'booleanLiteral', 'conditional', 'esSymbol', 'index', 'indexedAccess',
  'intersection', 'never', 'nonPrimitive', 'null', 'number', 'numberLiteral', 'string', 'stringLiteral', 'stringMapping',
  'substitution', 'templateLiteral', 'tuple', 'typeParameter', 'undefined', 'union', 'unknown', 'void',
];

/** The compiler, every read of a member of the flag enums counted by `Enum.member`. `without` hides one member. */
function countingCompiler(reads: Map<string, number>, without?: string): typeof ts {
  const counted = (name: Enum): object =>
    new Proxy(ts[name] as object, {
      get(target, member, receiver) {
        const key = `${name}.${String(member)}`;
        reads.set(key, (reads.get(key) ?? 0) + 1);
        return key === without ? undefined : (Reflect.get(target, member, receiver) as unknown);
      },
    });
  return { ...ts, ...Object.fromEntries(ENUMS.map((name) => [name, counted(name)])) } as typeof ts;
}

/** Every read of the view that needs a flag of the compiler, on every node of the fixture. */
function readEverything(view: ProgramView, nodes: readonly ts.Node[]): string[] {
  const { semantics } = view;
  const facts: string[] = [];
  for (const node of nodes) {
    const symbol = ts.isIdentifier(node) ? semantics.symbolAt(node) : undefined;
    if (symbol) {
      facts.push(...SYMBOL_FACTS.filter((fact) => semantics.symbolIs(symbol, fact)));
      semantics.aliasedSymbol(symbol);
      semantics.immediateAliasOf(symbol);
    }
    const type = semantics.typeAt(node);
    facts.push(...TYPE_FACTS.filter((fact) => semantics.typeIs(type, fact)));
    semantics.substitutionBaseOf(type);
    semantics.typeArgumentsOf(type);
    semantics.targetOf(type);
    semantics.tupleOf(type);
    semantics.typeTextAt(type, node);
    semantics.scopeSymbols(node);
    semantics.namesInScope(node);
  }
  return facts;
}

function nodesOf(program: ts.Program): ts.Node[] {
  const nodes: ts.Node[] = [];
  const walk = (node: ts.Node): void => {
    if (ts.isIdentifier(node) || ts.isVariableDeclaration(node)) nodes.push(node);
    ts.forEachChild(node, walk);
  };
  walk(program.getSourceFile('flags.ts') as ts.SourceFile);
  return nodes;
}

describe('flags of the classic semantics', () => {
  it('flags read once, arguments kept', () => {
    const program = createVirtualProgram('flags.ts', SOURCE);
    const nodes = nodesOf(program);
    const reads = new Map<string, number>();
    const view = createClassicBinding(countingCompiler(reads)).viewOf(program);
    const plain = createClassicBinding(ts).viewOf(program);
    try {
      const first = readEverything(view, nodes);
      expect(readEverything(view, nodes)).toEqual(first);
      expect(first).toEqual(readEverything(plain, nodes));
      expect(first).toEqual(expect.arrayContaining(['alias', 'class', 'tuple', 'array']));
      expect([...reads.keys()]).toEqual(expect.arrayContaining([
        'SymbolFlags.Alias', 'TypeFlags.Object', 'ObjectFlags.Reference', 'ElementFlags.Optional', 'TypeFormatFlags.NoTruncation',
      ]));
      expect([...reads].filter(([, times]) => times !== 1), 'each flag is read once by a view').toEqual([]);
    } finally {
      view.close();
      plain.close();
    }

    // A compiler that lacks a member is still named by the read that needs it, each time.
    const lacking = createClassicBinding(countingCompiler(new Map(), 'SymbolFlags.Class')).viewOf(program);
    try {
      const symbol = lacking.semantics.symbolAt(nodes.find(ts.isIdentifier) as ts.Identifier);
      expect(symbol).toBeDefined();
      for (let call = 0; call < 2; call += 1) {
        expect(() => lacking.semantics.symbolIs(symbol as NonNullable<typeof symbol>, 'class')).toThrow('typescript SymbolFlags has no member Class');
      }
    } finally {
      lacking.close();
    }

    // One, two and three arguments reach the operation in order, and an omitted one is absent.
    const operations = { take: (a?: number, b?: number, c?: number): unknown[] => [a, b, c] };
    const wrapped = guarded(operations, () => {}, (error) => error);
    expect(wrapped.take(1)).toEqual([1, undefined, undefined]);
    expect(wrapped.take(1, 2)).toEqual([1, 2, undefined]);
    expect(wrapped.take(1, 2, 3)).toEqual([1, 2, 3]);
  });
});
