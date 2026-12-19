import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { Analyzer } from '../../packages/core/src/analyzer/index';
import { Generator, GraphValidator, snapshotOfFiles, type Snapshot } from '../../packages/core/src/generator/index';
import { DEBUGS, EMITTERS, EXPECTED_DIR, GOLDEN_ROOT, goldenCases, portable, type Debug, type Emitter, type GoldenCase } from './helpers/golden-corpus';
import { programOf } from './helpers/golden-outputs';

// #317: the generator is built from a graph and one object of named options. The stored texts of the golden corpus (#311) are
// the reference: an option object that holds the values of the corpus gives the stored text, whatever the order it is written in.

const SLOW = 900_000;

/** What the constructor is given besides the graph. Passed through a loose type until the constructor takes the object. */
interface Options {
  directSymbolNames?: boolean;
  outputDir?: string;
  debugHelpers?: boolean;
  testOverrides?: boolean;
  emitter?: Emitter;
  identity?: { root?: string };
  provenance?: { snapshot?: Snapshot };
}
type Graph = ConstructorParameters<typeof Generator>[0];
const Built = Generator as unknown as new (graph: Graph, options?: Options) => Generator;

/** The one case analysed in `compatible` mode, as the corpus does. */
function validationOf(golden: GoldenCase): 'strict' | 'compatible' {
  return golden.name === 'diag-NEO_CLOSED_REQUIRES_STRICT' ? 'compatible' : 'strict';
}

function storedText(golden: GoldenCase, variant: string): string {
  return readFileSync(path.join(EXPECTED_DIR, golden.name, `generated.${variant}.ts`), 'utf8');
}

/** The output of every container of the case, as the corpus writes it, with the generator built by `build`. */
function renderedBy(golden: GoldenCase, build: (graph: Graph, paths: Pick<Options, 'outputDir' | 'identity' | 'provenance'>) => Generator): string {
  const program = programOf(golden);
  const outputDir = path.join(EXPECTED_DIR, golden.name);
  const analyzer = new Analyzer(program, { root: GOLDEN_ROOT, validation: validationOf(golden) });
  const snapshot = snapshotOfFiles(new Map(program.getSourceFiles().map((file) => [file.fileName, file.text])));
  const parts: string[] = [];
  let graphs: ReturnType<Analyzer['extractAll']> = [];
  try {
    graphs = analyzer.extractAll();
  } catch (error) {
    parts.push(`// refused: ${portable(error instanceof Error ? error.message : String(error)).split('\n')[0]}\n`);
  }
  for (const graph of graphs) {
    try {
      new GraphValidator().validate(graph);
      parts.push(build(graph, { outputDir, identity: { root: GOLDEN_ROOT }, provenance: { snapshot } }).generateRendered().code);
    } catch (error) {
      parts.push(`// refused: ${portable(error instanceof Error ? error.message : String(error)).split('\n')[0]}\n`);
    }
  }
  return portable(parts.join('\n'));
}

describe('generator options on the golden corpus', () => {
  it('no option but the paths equals the stored optimized on text', { timeout: SLOW }, () => {
    const cases = goldenCases();
    expect(cases.length).toBeGreaterThan(50);
    const differing: string[] = [];
    for (const golden of cases) {
      const text = renderedBy(golden, (graph, paths) => new Built(graph, paths));
      if (text !== storedText(golden, 'optimized.on')) differing.push(golden.name);
    }
    expect(differing).toEqual([]);
  });

  it('every option set equals the stored text, both emitters, debug on and off', { timeout: SLOW }, () => {
    const differing: string[] = [];
    for (const golden of goldenCases()) {
      for (const emitter of EMITTERS as readonly Emitter[]) {
        for (const debug of DEBUGS as readonly Debug[]) {
          const text = renderedBy(golden, (graph, paths) => new Built(graph, {
            directSymbolNames: false,
            testOverrides: false,
            debugHelpers: debug === 'on',
            emitter,
            ...paths,
          }));
          if (text !== storedText(golden, `${emitter}.${debug}`)) differing.push(`${golden.name} ${emitter}.${debug}`);
        }
      }
    }
    expect(differing).toEqual([]);
  });
});
