import { Analyzer } from '../../../src/analyzer/Analyzer';
import type { DependencyGraph } from '../../../src/model/graph';
import type { PlainService } from '../../helpers/plainFacts';
import { captureRoot, memoryProgram } from '../../helpers/memoryModules';

/** The root every test of this folder analyses under. Its files sit at `<ROOT>/<name>`. */
export const ROOT = captureRoot('').replace(/\/$/, '');

/** A virtual project: file name (below the root) to text. Every file is a root of the program. */
export function project(files: Record<string, string>): Map<string, string> {
  return new Map(Object.entries(files).map(([name, text]) => [captureRoot(name), text]));
}

export function analyzerOf(files: Record<string, string>): Analyzer {
  return new Analyzer(memoryProgram(project(files)), { root: ROOT, validation: 'strict' });
}

/** The services of every graph, in registration order. */
export function servicesOf(graphs: readonly DependencyGraph[]): PlainService[] {
  return graphs.flatMap((graph) => [...graph.nodes.values()].map((node) => node.service as PlainService));
}

export const HEAD = "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';\n";
