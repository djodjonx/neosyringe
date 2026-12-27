import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { Generator } from '../../src/generator';
import type { DependencyGraph, DependencyNode, ServiceDefinition, SourceOrigin } from '../../src/model/graph';

// A graph written by hand from plain values, no TypeScript program: the text is the golden text of the equivalent source
// (tests/golden/sources/mode-open/container.ts), for the two emitters. Nothing here creates, reads or casts a compiler object.

const GOLDEN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../tests/golden');
const SOURCE = path.join(GOLDEN, 'sources/mode-open/container.ts');
const OUTPUT_DIR = path.join(GOLDEN, 'expected/mode-open');

function origin(start: number, length: number): SourceOrigin {
  return { file: SOURCE, start, length };
}

/** The class a registration names: the declaring file as the compiler spells it (`path`), and the project-relative facts. */
function classNamed(name: string, start: number) {
  return {
    id: `sources/mode-open/container.ts#${start}`,
    name,
    file: 'sources/mode-open/container.ts',
    path: SOURCE,
    classBinding: true as const,
    loadEffect: true as const,
  };
}

function nodeOf(name: string, tokenId: string, start: number, registration: SourceOrigin, dependencies: string[]): DependencyNode {
  const reference = classNamed(name, start);
  // `Partial` while the model asks for the compiler node: the cast goes with it.
  const service: Partial<ServiceDefinition> = {
    tokenId,
    type: 'autowire',
    lifecycle: 'singleton',
    isInterfaceToken: false,
    isScoped: false,
    implementationBinding: name,
    tokenBinding: name,
    implementationClass: reference,
    tokenClass: reference,
    registrationOrigin: registration,
    tokenPropertyOrigin: origin(registration.start + 2, registration.length - 4),
    registrationId: `sources/mode-open/container.ts:${registration.start}`,
    ownership: 'owned',
    dependencyEdges: dependencies.map((dependency, index) => ({
      tokenId: dependency,
      paramIndex: index,
      paramName: 'clock',
      optional: false,
      multi: false,
      origin: 'declared' as const,
    })),
  };
  return { service: service as ServiceDefinition, dependencies };
}

function plainGraph(): DependencyGraph {
  const clock = nodeOf('Clock', 'Clock_a6f8d1b3', 74, origin(267, 16), []);
  const report = nodeOf('Report', 'Report_01041efb', 110, origin(285, 17), ['Clock_a6f8d1b3']);
  return {
    containerId: 'GoldenOpen',
    nodes: new Map([
      ['Clock_a6f8d1b3', clock],
      ['Report_01041efb', report],
    ]),
    roots: [],
    errors: [],
    exportedVariableName: 'c',
    variableStatementStart: 163,
    variableExportModifier: 'export',
    defineBuilderConfigStart: 180,
    defineBuilderConfigIdentityOffset: 180,
    defineBuilderConfigEnd: 306,
    sourceFileName: SOURCE,
    containerName: 'GoldenOpen',
    containerKey: 'Container_468ce4f2',
    optimizationMode: 'open',
    // A token held by its class answers its interface key too: the analyzer says so on the graph.
    otherSpellings: new Map([
      ['Clock_a6f8d1b3', {}],
      ['Report_01041efb', {}],
    ]),
    retention: new Map([
      ['sources/mode-open/container.ts:267', { kind: 'parent-boundary' }],
      ['sources/mode-open/container.ts:285', { kind: 'parent-boundary' }],
    ]),
  };
}

/** The text of the output, or the first line of the refusal, as the golden corpus stores a refusal. */
function outputOf(emitter: 'reference' | 'optimized'): string {
  try {
    return new Generator(plainGraph(), {
      directSymbolNames: false,
      outputDir: OUTPUT_DIR,
      debugHelpers: false,
      testOverrides: false,
      emitter,
      identity: { root: GOLDEN },
    }).generate();
  } catch (error) {
    return `// refused: ${(error instanceof Error ? error.message : String(error)).split('\n')[0]}\n`;
  }
}

describe('a plain graph', () => {
  it('a plain graph gives the golden text', () => {
    for (const emitter of ['reference', 'optimized'] as const) {
      const golden = readFileSync(path.join(OUTPUT_DIR, `generated.${emitter}.off.ts`), 'utf8');
      expect(outputOf(emitter), `emitter ${emitter}`).toBe(golden);
    }
  });
});
