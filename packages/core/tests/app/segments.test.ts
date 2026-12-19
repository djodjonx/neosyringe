import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import { Analyzer } from '../../src/analyzer/Analyzer';
import type { DependencyGraph, DependencyNode } from '../../src/analyzer/types';
import { copiesToSegments } from '../../src/app/copies';
import { analysisSnapshot, attachRewrites, rewritesIn } from '../../src/app/rewrites';
import { collectUseSiteEdits } from '../../src/app/useSiteEdits';
import { snapshotOfFiles, type CopyMapping } from '../../src/generator';
import type { SourceEdit, UsedTokenEntry } from '../../src/model/sourceEdit';
import { TSContext } from '../../src/TSContext';

// The copies, the rewrites and the snapshot of a plan, tested on the functions core/app holds. They were tests of the plugin
// (packages/unplugin/tests/t23-segments.test.ts) while the functions lived in the plugin.

const dirs: string[] = [];
let cwdToRestore: string | undefined;

afterEach(() => {
  if (cwdToRestore !== undefined) {
    process.chdir(cwdToRestore);
    cwdToRestore = undefined;
  }
  TSContext.reset();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function copy(generatedStart: number, sourceFile: string, sourceStart: number, length: number): CopyMapping {
  return { generatedStart, sourceFile, sourceStart, length };
}

describe('T23-P10 copiesToSegments turns the copies a Generator rendered into the copies of an edit', () => {
  it('T23-P10 a copy of the transformed file is source 0, with its own offsets', () => {
    const files = ['/p/app.ts'];
    expect(copiesToSegments([copy(5, '/p/app.ts', 40, 7)], files)).toEqual([{ gen: 5, orig: 40, length: 7, source: 0 }]);
    expect(files).toEqual(['/p/app.ts']);
  });

  it('T23-P10 another file is appended on first use and keeps its index', () => {
    const files = ['/p/app.ts'];
    const segments = copiesToSegments([
      copy(0, '/p/b.ts', 1, 2),
      copy(10, '/p/c.ts', 3, 4),
      copy(20, '/p/b.ts', 5, 6),
      copy(30, '/p/app.ts', 7, 8),
    ], files);
    expect(segments.map((segment) => segment.source)).toEqual([1, 2, 1, 0]);
    expect(segments.map((segment) => [segment.gen, segment.orig, segment.length])).toEqual([
      [0, 1, 2], [10, 3, 4], [20, 5, 6], [30, 7, 8],
    ]);
    expect(files).toEqual(['/p/app.ts', '/p/b.ts', '/p/c.ts']);
  });

  it('T23-P10 no copy gives no segment', () => {
    expect(copiesToSegments([], ['/p/app.ts'])).toEqual([]);
  });
});

describe('T23-P10 rewritesIn keeps the edits that sit inside a range', () => {
  const origin = { file: 'f.ts', start: 10, length: 10 };
  const edit = (start: number, end: number, text = 'T'): { start: number; end: number; text: string } => ({ start, end, text });

  it('T23-P10 an edit that sits inside, or touches both ends, is a rewrite; the others are not', () => {
    expect(rewritesIn(origin, [
      edit(12, 14, 'a'), edit(10, 11, 'first'), edit(19, 20, 'last'),
      edit(9, 11), edit(19, 21), edit(0, 5), edit(25, 30),
    ])).toEqual([
      { start: 10, end: 11, text: 'first' },
      { start: 12, end: 14, text: 'a' },
      { start: 19, end: 20, text: 'last' },
    ]);
  });

  it('T23-P10 an insertion inside the range is kept, in position order', () => {
    expect(rewritesIn(origin, [edit(15, 15, 'later'), edit(11, 11, 'sooner')]))
      .toEqual([{ start: 11, end: 11, text: 'sooner' }, { start: 15, end: 15, text: 'later' }]);
  });

  it('T23-P10 no edit gives no rewrite', () => {
    expect(rewritesIn(origin, [])).toEqual([]);
  });
});

function project(files: Record<string, string>): { program: ts.Program; graphs: DependencyGraph[]; dir: string } {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 't23-snapshot-')));
  dirs.push(dir);
  if (cwdToRestore === undefined) cwdToRestore = process.cwd();
  process.chdir(dir);
  const names: string[] = [];
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    writeFileSync(path.join(dir, name), text);
    names.push(path.join(dir, name));
  }
  const program = ts.createProgram(names, {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    noLib: true,
    types: [],
    baseUrl: dir,
    paths: { '@djodjonx/neosyringe': [fileURLToPath(new URL('../../../neosyringe/src/index.ts', import.meta.url))] },
  });
  return { program, graphs: new Analyzer(program, { root: process.cwd(), validation: 'strict' }).extractAll(), dir };
}

describe('T23-P10 analysisSnapshot holds the texts the graphs copy from, read from the Program', () => {
  const PART = [
    "import { definePartialConfig } from '@djodjonx/neosyringe';",
    'export class Remote {}',
    'export const part = definePartialConfig({',
    '  injections: [{ token: Remote, useFactory: true, dependencies: [], provider: () => new Remote() }],',
    '});',
    '',
  ].join('\n');
  const APP = [
    "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
    "import { part } from './part';",
    'class Local {}',
    'export const container = defineBuilderConfig({',
    '  extends: [part],',
    '  injections: [{ token: Local, useFactory: true, dependencies: [], provider: () => new Local() }],',
    '});',
    '',
  ].join('\n');
  const UNRELATED = 'export const unrelated = 1;\n';

  it('T23-P10 it holds the file of every origin, and nothing else of the Program', () => {
    const { program, graphs, dir } = project({ 'app.ts': APP, 'part.ts': PART, 'unrelated.ts': UNRELATED });
    const container = graphs.filter((graph) => graph.exportedVariableName === 'container');
    const snapshot = analysisSnapshot(container, TSContext.view(program));
    expect([...snapshot.files.keys()].sort()).toEqual([path.join(dir, 'app.ts').replace(/\\/g, '/'), path.join(dir, 'part.ts').replace(/\\/g, '/')]);
    expect(snapshot.files.get(path.join(dir, 'part.ts').replace(/\\/g, '/'))).toBe(PART);
    expect(snapshot.files.get(path.join(dir, 'app.ts').replace(/\\/g, '/'))).toBe(APP);
    expect(snapshot.id).toBe(snapshotOfFiles(snapshot.files).id);
  });

  it('T23-P10 a file the Program does not hold is not in the snapshot: its text is never guessed', () => {
    const { graphs, dir } = project({ 'app.ts': APP, 'part.ts': PART, 'unrelated.ts': UNRELATED });
    const container = graphs.filter((graph) => graph.exportedVariableName === 'container');
    const other = ts.createProgram([path.join(dir, 'unrelated.ts')], { noLib: true, types: [] });
    expect(other.getSourceFile(path.join(dir, 'app.ts').replace(/\\/g, '/'))).toBeUndefined();
    expect(analysisSnapshot(container, TSContext.view(other)).files.size).toBe(0);
  });

  it('T23-P10 graphs with no origin give an empty snapshot', () => {
    const { program } = project({ 'unrelated.ts': UNRELATED });
    expect(analysisSnapshot([], TSContext.view(program)).files.size).toBe(0);
  });
});


const MARKED_PART = [
  "import { definePartialConfig, useInterface } from '@djodjonx/neosyringe';",
  'export interface IA { n: number }',
  'export interface IR { n: number }',
  'export const part = definePartialConfig({',
  '  injections: [',
  '    {',
  '      token: useInterface<IR>(),',
  '      useFactory: true,',
  '      dependencies: [useInterface<IA>()],',
  '      provider: (k: { resolve(token: unknown): IA }) => k.resolve(useInterface<IA>()),',
  '    },',
  '  ],',
  '});',
  '',
].join('\n');

const MARKED_APP = [
  "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';",
  "import { part, type IA } from './part';",
  'interface IZ { held: unknown }',
  'interface IY { plain: number }',
  'class AImpl implements IA { n = 4; }',
  'export const container = defineBuilderConfig({',
  '  extends: [part],',
  '  injections: [',
  '    { token: useInterface<IA>(), provider: AImpl },',
  '    { token: useInterface<IZ>(), useValue: { held: useInterface<IA>() } },',
  '    { token: useInterface<IY>(), useFactory: true, dependencies: [], provider: () => ({ plain: 1 }) },',
  '  ],',
  '});',
  '',
].join('\n');

describe('T23-P10 attachRewrites carries the use-site rewrites of a provider and a useValue on the graph', () => {
  function attached(mutate?: (service: DependencyNode['service']) => void) {
    const { program, graphs, dir } = project({ 'app.ts': MARKED_APP, 'part.ts': MARKED_PART });
    const graph = graphs.find((item) => item.exportedVariableName === 'container');
    const view = TSContext.view(program);
    const file = view.sourceFile(path.join(dir, 'app.ts').replace(/\\/g, '/'));
    if (!graph || !file) throw new Error('graphe absent');
    const usedTokens = new Map<string, UsedTokenEntry>();
    const edits: readonly SourceEdit[] = collectUseSiteEdits(view, file, process.cwd(), usedTokens);
    if (mutate) for (const node of graph.nodes.values()) mutate(node.service);
    attachRewrites(graph, { view, file, edits, root: process.cwd(), usedTokens, foreign: new Map() });
    const byToken = (name: string) => {
      const found = [...graph.nodes.values()].find((node) => node.service.tokenId.includes(name));
      if (!found) throw new Error(`missing ${name}`);
      return found.service;
    };
    return { byToken };
  }

  const markerIn = (text: string, within: string): { start: number; end: number } => {
    const start = text.indexOf('useInterface<IA>()', text.indexOf(within));
    return { start, end: start + 'useInterface<IA>()'.length };
  };
  const rewritten = expect.stringMatching(/^"IA_[0-9a-f]+"$/);

  it('T23-P10 a useValue of this file: the marker is a rewrite at its offsets in this file', () => {
    const value = attached().byToken('IZ').valueRewrites;
    expect(value).toEqual([{ ...markerIn(MARKED_APP, 'useValue: { held:'), text: rewritten }]);
  });

  it('T23-P10 a factory written in another file: the marker is a rewrite at its offsets in that file', () => {
    const factory = attached().byToken('IR');
    expect(factory.factoryRewrites).toEqual([{ ...markerIn(MARKED_PART, '(k: {'), text: rewritten }]);
    expect(factory.factorySource).toContain('useInterface<IA>()');
  });

  it('T23-P10 a provider with nothing to rewrite has no rewrites at all', () => {
    const plain = attached().byToken('IY');
    expect(plain.factoryRewrites).toBeUndefined();
    expect(plain.valueRewrites).toBeUndefined();
  });

  it('T23-P10 a service whose origin names another file than its registration gets none', () => {
    const { byToken } = attached((service) => {
      if (service.valueOrigin) service.valueOrigin = { ...service.valueOrigin, file: '/elsewhere.ts' };
    });
    expect(byToken('IZ').valueRewrites).toBeUndefined();
  });
});
