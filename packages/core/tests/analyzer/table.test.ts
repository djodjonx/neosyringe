import { describe, expect, it } from 'vitest';
import type { Analyzer } from '../../src/analyzer/Analyzer';
import type * as ts from 'typescript';
import type { DependencyGraph, DependencyNode } from '../../src/model/graph';
import { HEAD, analyzerOf } from './plain-facts/analyze';

// The analyzer keeps the nodes and the symbols of a registration in a table it owns (`Analyzer.compilerTable()`), keyed by
// the service, the scope input or the graph object. Two analyses in one process, of two programs that hold a file of one
// name, keep their own table: an answer of one is never the answer of the other.

/** What a test reads of the table: the compiler objects of one registration, scope input or parent class token. */
interface CompilerTable {
  registrationNode(service: DependencyNode['service']): ts.Node | undefined;
  implementationSymbol(service: DependencyNode['service']): ts.Symbol | undefined;
  tokenSymbol(service: DependencyNode['service']): ts.Symbol | undefined;
}

function sourceOf(className: string, name: string): Record<string, string> {
  return {
    'container.ts': `${HEAD}class ${className} {}\nexport const c = defineBuilderConfig({ name: '${name}', injections: [{ token: ${className} }] });\n`,
  };
}

function tableOf(analyzer: Analyzer): CompilerTable {
  const table = (analyzer as unknown as { compilerTable?: () => CompilerTable }).compilerTable;
  expect(typeof table, 'Analyzer.compilerTable').toBe('function');
  return (table as () => CompilerTable).call(analyzer);
}

function serviceOf(graph: DependencyGraph | undefined): DependencyNode['service'] {
  const node = [...(graph?.nodes.values() ?? [])][0];
  if (node === undefined) throw new Error('the graph holds one registration');
  return node.service;
}

describe('the compiler table of an analysis', () => {
  it('two analyzers keep their table', () => {
    const first = analyzerOf(sourceOf('Alpha', 'First'));
    const second = analyzerOf(sourceOf('Beta', 'Second'));
    // Interleaved: the second analysis runs between the first one and its reads.
    const firstGraph = first.extractAll()[0];
    const secondGraph = second.extractAll()[0];
    const alpha = serviceOf(firstGraph);
    const beta = serviceOf(secondGraph);

    const firstTable = tableOf(first);
    const secondTable = tableOf(second);
    expect(firstTable).not.toBe(secondTable);

    expect(firstTable.implementationSymbol(alpha)?.getName()).toBe('Alpha');
    expect(firstTable.tokenSymbol(alpha)?.getName()).toBe('Alpha');
    expect(firstTable.registrationNode(alpha)?.getText()).toContain('Alpha');
    expect(secondTable.implementationSymbol(beta)?.getName()).toBe('Beta');
    expect(secondTable.registrationNode(beta)?.getText()).toContain('Beta');

    // A service of one analysis is unknown to the table of the other.
    expect(secondTable.implementationSymbol(alpha)).toBeUndefined();
    expect(secondTable.registrationNode(alpha)).toBeUndefined();
    expect(firstTable.registrationNode(beta)).toBeUndefined();

    // A third analysis of the first program does not move what the first table answers.
    first.extractAll();
    expect(firstTable.registrationNode(alpha)?.getText()).toContain('Alpha');
    expect(tableOf(first)).toBe(firstTable);
  });
});
