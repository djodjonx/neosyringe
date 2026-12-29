import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { Analyzer } from '../../src/analyzer';
import type { AnalysisError } from '../../src/analyzer/types';
import { createVirtualProgram } from '../helpers/createVirtualProgram';
import { analysisContext } from '../helpers/analysisContext';
import { spanTextOf } from '../helpers/spanText';

const FILE = 'unknown-key.ts';

/** The smallest lib: parsing the default one, DOM included, was most of the cost of a program here. */
const OPTIONS: ts.CompilerOptions = {
  target: ts.ScriptTarget.ES2020,
  module: ts.ModuleKind.CommonJS,
  strict: true,
  lib: ['lib.es5.d.ts'],
};

/** The ten keys of the `Injection` union, in the order the message lists them. */
const KNOWN_KEYS = ['token', 'useExisting', 'scoped', 'provider', 'useFactory', 'useValue', 'lifecycle', 'ownership', 'multi', 'dependencies'];
const KNOWN_SENTENCE = `Known keys: ${KNOWN_KEYS.join(', ')}.`;

const HEADER = `
import { defineBuilderConfig, definePartialConfig, useInterface } from '@djodjonx/neosyringe';
interface IThing { run(): string }
class Db { q(): number { return 1; } }
class Impl implements IThing { run(): string { return 'impl'; } }
`;

interface Paths {
  all: AnalysisError[];
  graph: AnalysisError[];
}

/** `extractAllErrors()` and the errors of the graphs the build reads, restricted to one predicate. */
function bothPaths(source: string, keep: (error: AnalysisError) => boolean = isUnsupported): Paths {
  const program: ts.Program = createVirtualProgram(FILE, `${HEADER}\n${source}`, OPTIONS);
  const analyzer = new Analyzer(program, analysisContext());
  return {
    all: analyzer.extractAllErrors().filter(keep),
    graph: analyzer.extractAll().flatMap((graph) => graph.errors ?? []).filter(keep),
  };
}

const isUnsupported = (error: AnalysisError): boolean => error.code === 'NEO_CONFIG_UNSUPPORTED';
const isUnknownKey = (error: AnalysisError): boolean => error.message.includes('unknown registration key');

const builder = (registration: string): string => `
  export const container = defineBuilderConfig({ name: 'A', injections: [${registration}] });
`;

const texts = (errors: readonly AnalysisError[]): string[] => errors.map((error) => spanTextOf(error));

describe('unknown registration key', () => {
  it.each([
    { label: '0 key', registration: '{ token: Db }', nodes: [] as string[] },
    { label: '1 key', registration: "{ token: Db, lifecyle: 'transient' }", nodes: ['lifecyle'] },
    { label: '2 keys', registration: "{ token: Db, lifecyle: 'transient', foo: 1 }", nodes: ['lifecyle', 'foo'] },
    // A9: the four forms keep their one refusal, then each unknown key adds its own error.
    { label: 'quoted key and 1 key', registration: "{ 'token': Db, lifecyle: 'x' }", nodes: ["'token': Db", 'lifecyle'] },
    { label: 'computed key and 1 key', registration: "{ ['token']: Db, lifecyle: 'x' }", nodes: ["['token']: Db", 'lifecyle'] },
    { label: 'shorthand and 1 key', registration: "{ token, lifecyle: 'x' }", nodes: ['token', 'lifecyle'] },
    { label: 'spread and 2 keys', registration: "{ ...base, lifecyle: 'x', foo: 1 }", nodes: ['...base', 'lifecyle', 'foo'] },
  ])('U1 one error per unknown key on both paths: $label', ({ registration, nodes }) => {
    const { all, graph } = bothPaths(`
      const token = Db;
      const base = { token: Db };
      ${builder(registration)}
    `);

    expect(texts(all)).toEqual(nodes);
    expect(texts(graph)).toEqual(nodes);
    for (const error of [...all, ...graph]) {
      expect(error.type).toBe('unsupported');
      expect(error.code).toBe('NEO_CONFIG_UNSUPPORTED');
    }
  });

  it('U2 message names lifecyle and suggests lifecycle, foo none', () => {
    const { all, graph } = bothPaths(builder("{ token: Db, lifecyle: 'transient', foo: 1 }"));

    const typo = `NEO_CONFIG_UNSUPPORTED: unknown registration key 'lifecyle'. Did you mean 'lifecycle'? ${KNOWN_SENTENCE}`;
    const plain = `NEO_CONFIG_UNSUPPORTED: unknown registration key 'foo'. ${KNOWN_SENTENCE}`;
    expect(all.map((error) => error.message)).toEqual([typo, plain]);
    expect(graph.map((error) => error.message)).toEqual([typo, plain]);
  });

  it('U3 no token reports tokn', () => {
    const { all, graph } = bothPaths(builder('{ tokn: Db }'));

    expect(texts(all)).toEqual(['tokn']);
    expect(texts(graph)).toEqual(['tokn']);
    expect(all[0]?.message).toContain("Did you mean 'token'?");
  });

  it('U4 typo in a shared partial and in useExisting', () => {
    const shared = bothPaths(`
      export const shared = definePartialConfig({ injections: [{ token: Db, lifecyle: 'transient' }] });
      export const first = defineBuilderConfig({ name: 'First', extends: [shared], injections: [] });
      export const second = defineBuilderConfig({ name: 'Second', extends: [shared], injections: [] });
    `);
    // The two programs share a file name: each text is read before the next program is made.
    const sharedTexts = { all: texts(shared.all), graph: texts(shared.graph) };
    const alias = bothPaths(builder(`
      { token: Impl },
      { token: useInterface<IThing>(), useExisting: Impl, lifecyle: 'transient' }
    `));

    // A partial is read once by extractAllErrors() and once per host on the graph path.
    expect(sharedTexts.all).toEqual(['lifecyle']);
    expect(sharedTexts.graph).toEqual(['lifecyle', 'lifecyle']);
    expect(texts(alias.all)).toEqual(['lifecyle']);
    expect(texts(alias.graph)).toEqual(['lifecyle']);
  });

  const VALID: Array<{ key: string; registration: string }> = [
    { key: 'token', registration: '{ token: Db }' },
    { key: 'provider', registration: '{ token: Db, provider: Db }' },
    { key: 'useFactory', registration: '{ token: useInterface<IThing>(), provider: () => new Impl(), useFactory: true, dependencies: [] }' },
    { key: 'lifecycle', registration: "{ token: Db, lifecycle: 'transient' }" },
    { key: 'scoped', registration: '{ token: Db, scoped: true }' },
    { key: 'useValue', registration: "{ token: useInterface<IThing>(), useValue: { run: () => 'v' } }" },
    { key: 'multi', registration: '{ token: Db, multi: true }' },
    { key: 'ownership', registration: "{ token: useInterface<IThing>(), provider: () => new Impl(), dependencies: [], ownership: 'owned' }" },
    { key: 'useExisting', registration: '{ token: useInterface<IThing>(), useExisting: Db }' },
    { key: 'dependencies', registration: '{ token: useInterface<IThing>(), provider: () => new Impl(), dependencies: [] }' },
  ];

  it('U5 the list of the test holds the ten keys of Injection', () => {
    expect(VALID.map((entry) => entry.key).sort()).toEqual([...KNOWN_KEYS].sort());
  });

  it.each(VALID)('U5 ten keys accepted, each typo refused: $key', ({ key, registration }) => {
    const accepted = bothPaths(builder(registration), isUnknownKey);
    expect(accepted.all, `${key} accepted on extractAllErrors()`).toEqual([]);
    expect(accepted.graph, `${key} accepted on the graph path`).toEqual([]);

    const typo = `${key}x`;
    const withTypo = registration.replace(/\s*}$/, `, ${typo}: 1 }`);
    const refused = bothPaths(builder(withTypo), isUnknownKey);
    expect(texts(refused.all), `${typo} on extractAllErrors()`).toEqual([typo]);
    expect(texts(refused.graph), `${typo} on the graph path`).toEqual([typo]);
    expect(refused.all[0]?.message).toContain(`unknown registration key '${typo}'. Did you mean '${key}'?`);
    expect(refused.graph[0]?.message).toContain(`unknown registration key '${typo}'. Did you mean '${key}'?`);
  });

  const REFUSAL = 'NEO_CONFIG_UNSUPPORTED: a registration property must be written inline in defineBuilderConfig. Write it as `key: value` with an identifier key.';

  it.each([
    { label: 'quoted key', registration: "{ 'token': Db, lifecyle: 'x' }", refused: "'token': Db" },
    { label: 'computed key', registration: "{ ['token']: Db, lifecyle: 'x' }", refused: "['token']: Db" },
    { label: 'shorthand', registration: "{ token, lifecyle: 'x' }", refused: 'token' },
    { label: 'spread', registration: "{ ...base, lifecyle: 'x' }", refused: '...base' },
  ])('U6 $label keeps its refusal, then one error per unknown key', ({ registration, refused }) => {
    const { all, graph } = bothPaths(`
      const token = Db;
      const base = { token: Db };
      ${builder(registration)}
    `);

    for (const errors of [all, graph]) {
      expect(texts(errors)).toEqual([refused, 'lifecyle']);
      expect(errors[0]?.message).toBe(REFUSAL);
      expect(errors[1]?.message).toBe(`NEO_CONFIG_UNSUPPORTED: unknown registration key 'lifecyle'. Did you mean 'lifecycle'? ${KNOWN_SENTENCE}`);
    }
  });
});
