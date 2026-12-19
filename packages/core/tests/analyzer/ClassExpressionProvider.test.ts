import { describe, expect, it } from 'vitest';
import { Analyzer } from '../../src/analyzer';
import type { AnalysisError, DependencyEdge, DependencyGraph } from '../../src/analyzer/types';
import { GraphValidator } from '../../src/generator/GraphValidator';
import { createVirtualProgram } from '../helpers/createVirtualProgram';
import { analysisContext } from '../helpers/analysisContext';
import { spanTextOf } from '../helpers/spanText';

const FILE = 'class-expression-provider.ts';

const HEAD = `
import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
interface IFoo { bar?: unknown }
class Bar {}
class Baz {}
`;

interface Paths {
  /** `extractAllErrors()`: the CLI and the editor. */
  all: AnalysisError[];
  /** The graphs the build reads, validated the way the generator validates them. */
  graph: Array<{ code?: string; message: string; dependencyId?: string }>;
  /** Errors the build path itself collects while it reads the constructors. */
  read: AnalysisError[];
  graphs: DependencyGraph[];
}

function paths(source: string): Paths {
  const analyzer = new Analyzer(createVirtualProgram(FILE, `${HEAD}${source}`), analysisContext());
  const graphs = analyzer.extractAll();
  const validator = new GraphValidator();
  return {
    all: analyzer.extractAllErrors(),
    graph: graphs.flatMap((graph) => validator.validateAll(graph).errors),
    read: graphs.flatMap((graph) => graph.errors ?? []),
    graphs,
  };
}

function container(provider: string, injections = ''): string {
  return `export const c = defineBuilderConfig({ name: 'A', injections: [${injections}{ token: useInterface<IFoo>(), provider: ${provider} }] });`;
}

function edgesOf(graphs: readonly DependencyGraph[]): DependencyEdge[] {
  const node = graphs.flatMap((graph) => [...graph.nodes.values()]).find((candidate) => candidate.service.implementationClass !== undefined);
  return node?.service.dependencyEdges ?? [];
}

const missing = (errors: readonly AnalysisError[]): AnalysisError[] => errors.filter((error) => error.code === 'NEO_MISSING_PROVIDER');
const unsupported = (errors: readonly AnalysisError[]): AnalysisError[] => errors.filter((error) => error.code === 'NEO_CONFIG_UNSUPPORTED');

describe('Class expression provider', () => {
  it('zero, one, two parameters on both paths', () => {
    const one = paths(`const FooImpl = class implements IFoo { constructor(public bar: Bar) {} };\n${container('FooImpl')}`);
    expect(missing(one.all)).toHaveLength(1);
    expect(missing(one.all)[0]?.message).toContain("'Bar'");
    expect(missing(one.all)[0]?.context?.chain?.[1]).toBe('Bar');
    expect(one.graph).toHaveLength(1);
    expect(one.graph[0]?.code).toBe('NEO_MISSING_PROVIDER');
    expect(one.graph[0]?.message).toContain("'Bar'");

    const two = paths(`const FooImpl = class implements IFoo { constructor(public bar: Bar, public baz: Baz) {} };\n${container('FooImpl')}`);
    expect(missing(two.all).map((error) => error.context?.chain?.[1])).toEqual(['Bar', 'Baz']);
    expect(two.graph.map((error) => error.message.match(/'(Bar|Baz)'/)?.[1])).toEqual(['Bar', 'Baz']);

    for (const inner of ['FooImpl', 'Inner']) {
      const text = `const FooImpl = class ${inner} implements IFoo { constructor(public bar: Bar) {} };`;
      const unregistered = paths(`${text}\n${container('FooImpl')}`);
      expect(missing(unregistered.all), `class ${inner}: editor path`).toHaveLength(1);
      expect(missing(unregistered.all)[0]?.context?.chain?.[1], `class ${inner}: editor path`).toBe('Bar');
      expect(unregistered.graph, `class ${inner}: build path`).toHaveLength(1);
      expect(unregistered.graph[0]?.message, `class ${inner}: build path`).toContain("'Bar'");
      const registered = paths(`${text}\n${container('FooImpl', '{ token: Bar }, ')}`);
      expect(registered.all, `class ${inner}, Bar registered: editor path`).toEqual([]);
      expect(registered.graph, `class ${inner}, Bar registered: build path`).toEqual([]);
      expect(registered.read, `class ${inner}, Bar registered: read`).toEqual([]);
    }

    const none = paths(`const FooImpl = class implements IFoo { bar = 1; };\n${container('FooImpl')}`);
    expect(none.all, 'zero parameters, editor path').toEqual([]);
    expect(none.graph, 'zero parameters, build path').toEqual([]);
    expect(none.read, 'zero parameters, read').toEqual([]);
  }, 30_000);

  it('edges equal the declaration, declared and inherited', () => {
    const base = 'class Base { constructor(public bar: Bar) {} }\n';
    const cases = [
      {
        origin: 'declared',
        declaration: 'class FooImpl implements IFoo { constructor(public bar: Bar) {} }',
        expression: 'const FooImpl = class implements IFoo { constructor(public bar: Bar) {} };',
      },
      {
        origin: 'inherited',
        declaration: `${base}class FooImpl extends Base implements IFoo {}`,
        expression: `${base}const FooImpl = class extends Base implements IFoo {};`,
      },
    ];
    for (const { origin, declaration, expression } of cases) {
      const declared = paths(`${declaration}\n${container('FooImpl')}`);
      const read = paths(`${expression}\n${container('FooImpl')}`);
      expect(edgesOf(read.graphs), origin).toHaveLength(1);
      expect(edgesOf(read.graphs)[0]?.origin, origin).toBe(origin);
      expect(edgesOf(read.graphs), `${origin}: build path edges`).toEqual(edgesOf(declared.graphs));
      expect(read.all.map((error) => error.message), `${origin}: editor path`).toEqual(declared.all.map((error) => error.message));
      expect(read.graph.map((error) => error.message), `${origin}: build path verdict`).toEqual(declared.graph.map((error) => error.message));
      expect(missing(read.all), `${origin}: Bar is missing`).toHaveLength(1);
    }

    for (const inner of ['FooImpl', 'Inner']) {
      const declared = paths(`class FooImpl implements IFoo { constructor(public bar: Bar) {} }\n${container('FooImpl')}`);
      const read = paths(`const FooImpl = class ${inner} implements IFoo { constructor(public bar: Bar) {} };\n${container('FooImpl')}`);
      expect(edgesOf(read.graphs), `class ${inner}: build path edges`).toEqual(edgesOf(declared.graphs));
      expect(edgesOf(read.graphs), `class ${inner}`).toHaveLength(1);
      expect(read.all.map((error) => error.message), `class ${inner}: editor path`).toEqual(declared.all.map((error) => error.message));
      expect(read.graph.map((error) => error.message), `class ${inner}: build path verdict`).toEqual(declared.graph.map((error) => error.message));

      const rest = paths(`const FooImpl = class ${inner} implements IFoo { constructor(...bars: Bar[]) {} };\n${container('FooImpl')}`);
      for (const errors of [rest.all, rest.read]) {
        expect(unsupported(errors), `class ${inner}: rest`).toHaveLength(1);
        expect(unsupported(errors)[0]?.message, `class ${inner}: rest`).toBe("Constructor 'FooImpl' parameter 'bars' is a rest parameter");
      }
    }

    const optional = paths(`const FooImpl = class implements IFoo { constructor(public bar?: Bar) {} };\n${container('FooImpl')}`);
    expect(edgesOf(optional.graphs)[0]?.optional, 'bar?: Bar is optional').toBe(true);
    expect(optional.all, 'an optional Bar is not required').toEqual([]);
    expect(optional.graph).toEqual([]);

    const rest = paths(`const FooImpl = class implements IFoo { constructor(...bars: Bar[]) {} };\n${container('FooImpl')}`);
    for (const errors of [rest.all, rest.read]) {
      expect(unsupported(errors)).toHaveLength(1);
      expect(unsupported(errors)[0]?.message).toBe("Constructor 'FooImpl' parameter 'bars' is a rest parameter");
    }
  }, 30_000);

  it('unreadable providers are refused at the provider, Ext kept', () => {
    const shapes = [
      {
        provider: 'Mixed',
        source: `function WithLog<T extends new (...args: any[]) => object>(base: T) { return class extends base {}; }
          class Base { constructor(public bar: Bar) {} }
          const Mixed = WithLog(Base);`,
      },
      { provider: 'Ext1', source: 'declare const Ext1: new (bar: Bar) => IFoo;' },
      {
        provider: 'Alias',
        source: `class FooDecl implements IFoo { constructor(public bar: Bar) {} }
          const Alias = FooDecl;`,
      },
    ];
    for (const { provider, source } of shapes) {
      const result = paths(`${source}\n${container(provider)}`);
      for (const [name, errors] of [['editor', result.all], ['build', result.read]] as const) {
        const refused = unsupported(errors);
        expect(refused, `${provider}: ${name}`).toHaveLength(1);
        expect(refused[0]?.type, `${provider}: ${name}`).toBe('unsupported');
        expect(spanTextOf(refused[0]), `${provider}: ${name}`).toBe(provider);
        expect(refused[0]?.message, `${provider}: ${name}`).toContain(`'${provider}'`);
        expect(refused[0]?.message, `${provider}: ${name}`).toMatch(/constructor cannot be read/);
      }
    }

    const guard = paths(`declare const Ext: new () => IFoo;\n${container('Ext')}`);
    expect(guard.all, 'Ext: editor').toEqual([]);
    expect(guard.read, 'Ext: build').toEqual([]);
    expect(guard.graph, 'Ext: validation').toEqual([]);
  }, 30_000);
});
