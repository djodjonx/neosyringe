import { describe, expect, it } from 'vitest';
import type { PlainError } from '../../helpers/plainFacts';
import { DuplicateRegistrationError } from '../../../src/analyzer/errors/registrationErrors';
import { HEAD, analyzerOf } from './analyze';

const DUPLICATE = `${HEAD}interface IA {}\nclass Impl {}\nexport const c = defineBuilderConfig({ name: "C", injections: [\n`
  + '  { token: useInterface<IA>(), provider: Impl },\n  { token: useInterface<IA>(), provider: Impl },\n] });\n';

const LAST = `${HEAD}\nexport const list = [defineBuilderConfig({ name: "C", injections: [] })];`;

/** One source per error type. `spans` are the texts the errors point at (start, end), when the test knows them. */
const SOURCES: { label: string; type: PlainError['type']; text: string; spans?: [number, number][] }[] = [
  {
    label: 'duplicate',
    type: 'duplicate',
    text: DUPLICATE,
    // The diagnostics point at the `token` property, the graph at the whole registration.
    spans: [
      [DUPLICATE.lastIndexOf('token: useInterface<IA>()'), DUPLICATE.lastIndexOf('token: useInterface<IA>()') + 'token: useInterface<IA>()'.length],
      [DUPLICATE.lastIndexOf('{ token'), DUPLICATE.lastIndexOf('{ token') + '{ token: useInterface<IA>(), provider: Impl }'.length],
    ],
  },
  {
    label: 'type-mismatch',
    type: 'type-mismatch',
    text: `${HEAD}interface IA { a: string }\nclass Impl {}\nexport const c = defineBuilderConfig({ name: "C", injections: [\n { token: useInterface<IA>(), provider: Impl },\n] });\n`,
  },
  {
    label: 'missing',
    type: 'missing',
    text: `${HEAD}interface IA {}\nclass Needs { constructor(a: IA) {} }\nexport const c = defineBuilderConfig({ name: "C", injections: [{ token: Needs }] });\n`,
  },
  {
    label: 'cycle',
    type: 'cycle',
    text: `${HEAD}class A { constructor(b: B) {} }\nclass B { constructor(a: A) {} }\n`
      + 'export const c = defineBuilderConfig({ name: "C", injections: [{ token: A }, { token: B }] });\n',
  },
  {
    label: 'unsupported',
    type: 'unsupported',
    text: `${HEAD}export function make() {\n  return defineBuilderConfig({ name: "C", injections: [] });\n}\n`,
  },
  {
    // The error is at offset 0 of the file: line 0, character 0.
    label: 'first line',
    type: 'unsupported',
    text: `defineBuilderConfig({ name: "X", injections: [] });\nimport { defineBuilderConfig } from '@djodjonx/neosyringe';\n`,
    spans: [[0, 'defineBuilderConfig({ name: "X", injections: [] })'.length]],
  },
  {
    // The error is on the last line, and the file has no line break after it.
    label: 'last line',
    type: 'unsupported',
    text: LAST,
    spans: [[LAST.lastIndexOf('defineBuilderConfig('), LAST.lastIndexOf(')]') + 1]],
  },
];

/** The diagnostics of the program, and the errors the graphs of the build path carry. */
function errorsOf(text: string): PlainError[] {
  const analyzer = analyzerOf({ 'src/container.ts': text });
  const all = analyzer.extractAllErrors();
  let ofGraphs: PlainError[] = [];
  try {
    ofGraphs = [...analyzer.extractAll(), analyzer.extract()].flatMap((graph) => graph.errors ?? []);
  } catch {
    // A shape the analyzer cannot position has no graph: the diagnostics still carry its error.
  }
  return [...all, ...ofGraphs];
}

describe('error position', () => {
  it('each error type holds origin, line and character of the build error', () => {
    const seen = new Set<string>();
    for (const source of SOURCES) {
      const errors = errorsOf(source.text).filter((error) => error.type === source.type);
      expect(errors.length, `${source.label}: an error of type ${source.type}`).toBeGreaterThan(0);
      seen.add(source.label);
      for (const error of errors) {
        const start = error.node.getStart(error.sourceFile);
        // The build error of registrationErrors.ts:21-25, built on the same node.
        const build = new DuplicateRegistrationError(error.message, error.node, error.sourceFile);
        expect(error.origin, source.label).toEqual({ file: error.sourceFile.fileName, start, length: build.endOffset - start });
        expect({ line: error.line, character: error.character }, source.label).toEqual({ line: build.line, character: build.character });
        if (source.spans === undefined) continue;
        // The position of a text the test wrote itself, not read from the node.
        const span = source.spans.find(([from]) => from === start);
        expect(span, `${source.label}: the error starts at a text the test knows`).toBeDefined();
        expect(error.origin?.length, source.label).toBe((span?.[1] ?? 0) - start);
        const before = source.text.slice(0, start).split('\n');
        expect({ line: error.line, character: error.character }, source.label).toEqual({
          line: before.length - 1,
          character: before[before.length - 1].length,
        });
      }
    }
    expect([...seen]).toHaveLength(SOURCES.length);
  });
});
