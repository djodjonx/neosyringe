import type * as ts from 'typescript';
import { describe, expect, it } from 'vitest';
import type { ProgramView, NodeRef } from '../../src/compiler';
import * as snapshotModule from '../../src/analyzer/snapshot';
import type { ProjectSnapshot } from '../../src/analyzer/snapshot';
import type { DependencyGraph, DependencyNode } from '../../src/model/graph';
import type { AnalysisContext } from '../../src/model/analysisContext';
import type { Syntax } from '../../src/compiler';
import { TSContext } from '../../src/TSContext';
import { captureRoot, memoryProgram } from '../helpers/memoryModules';
import { analysisContext } from '../helpers/analysisContext';
import { HEAD, ROOT } from './plain-facts/analyze';

// One view of one program, analysed twice with no cache between the two runs: the two runs give equal graphs, and the symbol of a
// class is the same object in both and the one the view hands out. The entry that skips the memo by view is `createSnapshot`.

const FILE = captureRoot('app.ts');
const SOURCE = `${HEAD}export class Service {}\nexport const app = defineBuilderConfig({ name: 'App', injections: [{ token: Service }] });\n`;

type ViewOf = (program: ts.Program) => ProgramView;
type CreateSnapshot = (syntax: Syntax, view: ProgramView, context: AnalysisContext) => ProjectSnapshot;

function entries(): { viewOf: ViewOf; createSnapshot: CreateSnapshot } {
  const viewOf: unknown = Reflect.get(TSContext, 'view');
  const createSnapshot: unknown = Reflect.get(snapshotModule, 'createSnapshot');
  expect(typeof viewOf, 'TSContext.view').toBe('function');
  expect(typeof createSnapshot, 'createSnapshot of the snapshot module').toBe('function');
  return { viewOf: (program) => (viewOf as ViewOf).call(TSContext, program), createSnapshot: createSnapshot as CreateSnapshot };
}

function serviceOf(graph: DependencyGraph | undefined): DependencyNode['service'] {
  const node = [...(graph?.nodes.values() ?? [])][0];
  if (node === undefined) throw new Error('the graph holds one registration');
  return node.service;
}

/** The name of the class `Service`, as the view reads the file. */
function serviceName(view: ProgramView): NodeRef {
  const file = view.sourceFile(FILE);
  if (file === undefined) throw new Error('the program holds app.ts');
  const { syntax } = view;
  const found: NodeRef[] = [];
  const visit = (node: NodeRef): void => {
    const name = syntax.childOf(node, 'name');
    if (syntax.is(node, 'ClassDeclaration') && name !== undefined && syntax.literalTextOf(name) === 'Service') found.push(name);
    syntax.forEachChild(node, visit);
  };
  visit(view.rootOf(file));
  const [first] = found;
  if (first === undefined) throw new Error('app.ts declares the class Service');
  return first;
}

describe('one view, two analyses', () => {
  it('one view twice gives the same handles', () => {
    const { viewOf, createSnapshot } = entries();
    const program = memoryProgram(new Map([[FILE, SOURCE]]));
    const view = viewOf(program);
    expect(viewOf(program), 'a program has one view').toBe(view);
    const context = analysisContext({ root: ROOT });
    const first = createSnapshot(TSContext.syntax(), view, context);
    const second = createSnapshot(TSContext.syntax(), view, context);
    // The memo by view is not read: the two snapshots are two analyses.
    expect(second).not.toBe(first);
    expect(first.graphs()).toHaveLength(1);
    expect(second.graphs()).toEqual(first.graphs());
    expect(second.diagnostics()).toEqual(first.diagnostics());

    const known = view.semantics.symbolAt(serviceName(view));
    expect(known, 'the view reads the class Service').toBeDefined();
    const fromFirst = first.compilerTable().implementationSymbol(serviceOf(first.graphs()[0]));
    const fromSecond = second.compilerTable().implementationSymbol(serviceOf(second.graphs()[0]));
    expect(fromFirst).toBe(known);
    expect(fromSecond).toBe(fromFirst);
    expect(fromFirst?.name).toBe('Service');
  });
});
