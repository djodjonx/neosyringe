import { readFileSync } from 'node:fs';
import { Analyzer } from '@djodjonx/neosyringe-core/analyzer';
import * as ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import { NEO, removeProjects, writeProject } from '../../core/tests/helpers/unresolvedProject';
import { buildStandaloneHtml } from '../src/livePage';
import { graphToMermaid } from '../src/mermaid';
import { serializeGraph } from '../src/serialize';
import type { SerializableGraph } from '../src/types';

// #586: two generic interfaces have two labels, on the page and in Mermaid. Real projects, the real analysis.

afterEach(removeProjects);

/** The serialized graph of the container `name` of a project whose only source file is `source`. */
function graphOf(source: string, name: string): SerializableGraph {
  const root = writeProject({ 'src/container.ts': `${NEO}${source}` });
  const parsed = ts.getParsedCommandLineOfConfigFile(`${root}/tsconfig.json`, {}, {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
      throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'));
    },
  })!;
  const program = ts.createProgram(parsed.fileNames, parsed.options);
  const graphs = new Analyzer(program, { root, validation: 'strict' }).extractAll();
  return serializeGraph(graphs.find((graph) => graph.exportedVariableName === name)!);
}

interface Box { id: string; label: string }

/** The text of the data tag of the page: it ends at the first closing script tag, as a browser reads it. */
function dataTag(graph: SerializableGraph): string {
  return /id="neosyringe-data">([\s\S]*?)<\/script>/.exec(buildStandaloneHtml([graph]))?.[1] ?? '';
}

function pageBoxes(graph: SerializableGraph): Box[] {
  const [project] = JSON.parse(dataTag(graph)) as { containers: { nodes: Box[] }[] }[];
  return project!.containers[0]!.nodes;
}

/** The text of each Mermaid box, its `[lifecycle]` line left out, by Mermaid id. */
function mermaidBoxes(graph: SerializableGraph): Box[] {
  return [...graphToMermaid(graph).matchAll(/^ {2}(\w+)\["([^"]*?)(?:\\n\[[^\]]*\])?"\]/gm)]
    .map((match) => ({ id: match[1]!, label: match[2]! }));
}

const REPO = 'interface Repo<T> { get(): T }\n';

describe('the labels of generic interfaces', () => {
  it('two registered generics and a multi one are labelled with their type arguments', () => {
    const graph = graphOf(`${REPO}
interface Order {}
interface User {}
interface Item {}
class Orders { get(): any { return 1; } }
class Users { get(): any { return 1; } }
export const app = defineBuilderConfig({
  injections: [
    { token: useInterface<Repo<Order>>(), provider: Orders },
    { token: useInterface<Repo<User>>(), provider: Users },
    { token: useInterface<Repo<Item>>(), provider: Orders, multi: true },
  ],
});
`, 'app');
    const expected = ['Repo<Item> (Orders)', 'Repo<Order>', 'Repo<User>'];

    expect(pageBoxes(graph).map((box) => box.label).sort()).toEqual(expected);
    expect(mermaidBoxes(graph).map((box) => box.label).sort())
      .toEqual(expected.map((label) => label.replace('<', '#lt;').replace('>', '#gt;')));
  }, 60_000);

  it('a dependency the container does not hold is labelled', () => {
    const graph = graphOf(`${REPO}
interface Order {}
interface Bill {}
interface Item {}
interface Tag {}
interface Line {}
interface Note {}
interface Made {}
interface Reader {}
interface Handler {}
interface Step {}
class Orders { get(): any { return 1; } }
export const parent = defineBuilderConfig({
  injections: [{ token: useInterface<Repo<Order>>(), provider: Orders }],
});
export class Shop { constructor(order: Repo<Order>, bill?: Repo<Bill>) {} }
export class Consumer { constructor(note: Repo<Note>) {} }
export const child = defineBuilderConfig({
  useContainer: parent,
  injections: [
    { token: Shop },
    { token: useInterface<Made>(), useFactory: true, dependencies: [useInterface<Repo<Item>>()], provider: () => ({}) },
    { token: useInterface<Handler>(), useFactory: true, dependencies: [{ all: useInterface<Repo<Tag>>() }], provider: () => ({}) },
    { token: useInterface<Reader>(), useExisting: useInterface<Repo<Line>>() },
    { token: useInterface<Step>(), provider: Consumer, multi: true },
  ],
});
`, 'child');
    const held = new Set([...graph.nodes, ...(graph.multiNodes ?? [])].map((node) => node.tokenId));
    const expected = ['Repo<Bill>', 'Repo<Item>', 'Repo<Line>', 'Repo<Note>', 'Repo<Order>', 'Repo<Tag>'];

    const ghosts = pageBoxes(graph).filter((box) => !held.has(box.id.replace(/#\d+$/, '')));
    expect(ghosts.map((box) => box.label).sort()).toEqual(expected);
    const heldIds = new Set([...held].map((id) => id.replace(/[^a-zA-Z0-9_]/g, '_')));
    const outside = mermaidBoxes(graph).filter((box) => !heldIds.has(box.id.replace(/_1$/, '')));
    expect(outside.map((box) => box.label).sort())
      .toEqual(expected.map((label) => label.replace('<', '#lt;').replace('>', '#gt;')));
  }, 60_000);

  it('a union or a generic alias does not take the label of another token', () => {
    const graph = graphOf(`${REPO}
interface Order {}
interface User {}
interface Closable { close(): void }
interface Made {}
interface Second {}
type Id<T> = T;
class Orders { get(): any { return 1; } }
export class Shop { constructor(order: NonNullable<Order>) {} }
export const app = defineBuilderConfig({
  injections: [
    { token: useInterface<Order>(), useValue: {} },
    { token: useInterface<Repo<Order>>(), provider: Orders },
    { token: useInterface<Repo<Order> | Closable>(), provider: Orders },
    { token: useInterface<Repo<User> | Made>(), provider: Orders, multi: true },
    { token: Shop },
    {
      token: useInterface<Made>(),
      useFactory: true,
      dependencies: [useInterface<Repo<Order> | Repo<User>>(), useInterface<Id<Order>>()],
      provider: () => ({}),
    },
    { token: useInterface<Second>(), useExisting: useInterface<Repo<User> | Closable>() },
  ],
});
`, 'app');

    const labels = pageBoxes(graph).map((box) => box.label);
    expect(labels.filter((label) => label.includes('<'))).toEqual(['Repo<Order>']);
    expect(labels).toContain('Order');
    expect(mermaidBoxes(graph).map((box) => box.label).filter((label) => label.includes('#lt;'))).toEqual(['Repo#lt;Order#gt;']);
  }, 60_000);

  it('a label never closes the data tag of the page', () => {
    const graph = graphOf(`${REPO}
class Orders { get(): any { return 1; } }
export const app = defineBuilderConfig({
  injections: [{ token: useInterface<Repo<'</script>'>>(), provider: Orders }],
});
`, 'app');

    expect(dataTag(graph)).not.toContain('<');
    expect(pageBoxes(graph).map((box) => box.label)).toEqual(["Repo<'</script>'>"]);
  }, 60_000);

  it('the graph page of the docs says what a type label shows', () => {
    const page = readFileSync(new URL('../../../docs/tools/graph.md', import.meta.url), 'utf8');
    const [, said = ''] = /^(.*type arguments.*)$/m.exec(page) ?? [];

    expect(said).toContain('`Repo<Order>`');
    expect(said).toContain('`type` alias');
    expect(said).toContain('generic base class');
  });
});
