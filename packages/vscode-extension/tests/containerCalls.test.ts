import { expect, it, vi } from 'vitest';

vi.mock('vscode', () => {
  class Position {
    constructor(
      readonly line: number,
      readonly character: number,
    ) {}
  }

  class Range {
    constructor(
      readonly start: Position,
      readonly end: Position,
    ) {}
  }

  class CodeLens {
    constructor(
      readonly range: Range,
      readonly command: { title: string; command: string; arguments?: readonly string[] },
    ) {}
  }

  class EventEmitter {
    readonly event = (): void => {};
    fire(): void {}
  }

  return { Position, Range, CodeLens, EventEmitter };
});

import * as vscode from 'vscode';
import { NeoSyringeCodeLensProvider } from '../src/CodeLensProvider';
import { containerCallOffsets } from '../src/containerCalls';
import { modelOf } from '../src/map/model';
import type { PanelContainer } from '../src/panel/protocol';
import { box, reg, stateOf } from './helpers/states';

/**
 * Offsets come from `containerCallOffsets`. Lenses come from the real provider.
 * `vscode` is only the Range and CodeLens the provider constructs. The analysis is what `known` says it is.
 */

const REPRODUCTION = [
  "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
  '// defineBuilderConfig builds the container',
  "const label = 'defineBuilderConfig';",
  'export const container = defineBuilderConfig({ injections: [] });',
  '// defineBuilderConfig(hidden)',
  '"defineBuilderConfig("',
].join('\n');

function lensDocument(text: string, fsPath = '/x/a.ts') {
  return {
    getText: () => text,
    positionAt: (offset: number) => new vscode.Position(0, offset),
    uri: { fsPath },
  };
}

function lensesFor(text: string, fsPath = '/x/a.ts', known: PanelContainer[] = []) {
  const session = { listen: () => ({ dispose() {} }), start: () => {}, containers: known, model: modelOf(stateOf(known)) };
  return new NeoSyringeCodeLensProvider(session).provideCodeLenses(lensDocument(text, fsPath));
}

function offsetsOf(text: string, fsPath = '/x/a.ts'): number[] {
  return lensesFor(text, fsPath).map((lens) => lens.range.start.character);
}

it('one call among an import, a comment and a string', () => {
  const call = REPRODUCTION.indexOf('defineBuilderConfig({');
  expect(containerCallOffsets(REPRODUCTION)).toEqual([call]);
  const lenses = lensesFor(REPRODUCTION);
  expect(lenses).toHaveLength(1);
  const lens = lenses[0];
  if (!lens) throw new Error('missing lens');
  expect(lens.range.start.character).toBe(call);
  expect(lens.command?.command).toBe('neosyringe.showGraph');
  expect(lens.command?.arguments).toEqual(['/x/a.ts', call]);
});

it('block comment, single-quoted string and template hide no call', () => {
  const text = [
    '/* defineBuilderConfig( */',
    "'defineBuilderConfig('",
    '`defineBuilderConfig(`',
    'defineBuilderConfig({})',
  ].join('\n');
  const call = text.indexOf('defineBuilderConfig({}');
  expect(containerCallOffsets(text)).toEqual([call]);
  expect(offsetsOf(text)).toEqual([call]);
});

it('two calls give two offsets in source order', () => {
  const text = [
    'defineBuilderConfig({ injections: [] });',
    'export const other = defineBuilderConfig({ injections: [] });',
  ].join('\n');
  const first = text.indexOf('defineBuilderConfig');
  const second = text.indexOf('defineBuilderConfig', first + 1);
  expect(first).toBeLessThan(second);
  expect(containerCallOffsets(text)).toEqual([first, second]);
  expect(offsetsOf(text)).toEqual([first, second]);
});

it('a call with type arguments', () => {
  expect(containerCallOffsets('defineBuilderConfig<Shape>({})')).toEqual([0]);
});

it('a prefixed name gives no offset', () => {
  expect(containerCallOffsets('mydefineBuilderConfig({})')).toEqual([]);
});

it('a space before the parenthesis or the type arguments still counts', () => {
  expect(containerCallOffsets('defineBuilderConfig ({})')).toEqual([0]);
  expect(containerCallOffsets('defineBuilderConfig <Shape>({})')).toEqual([0]);
});

it('an import alone gives no offset', () => {
  const text = "import { defineBuilderConfig } from '@djodjonx/neosyringe';";
  expect(containerCallOffsets(text)).toEqual([]);
  expect(lensesFor(text)).toHaveLength(0);
  expect(containerCallOffsets('')).toEqual([]);
});

it('provideCodeLenses uses the call offsets', () => {
  expect(offsetsOf(REPRODUCTION)).toEqual(containerCallOffsets(REPRODUCTION));
});

it('each lens has the words of its container: by rank, and by place when the text has another count', () => {
  const known = [['one', 1], ['two', 2]].map(([name, count], index) =>
    box(String(name), Array.from({ length: Number(count) }, (_, rank) => reg(`S${rank}`)), { place: { file: '/x/a.ts', start: 500 + index, end: 600 } }));
  const titles = (text: string, containers = known): string[] => lensesFor(text, '/x/a.ts', containers).map((lens) => String(lens.command?.title));
  expect(titles('defineBuilderConfig(); defineBuilderConfig();')).toEqual(['$(type-hierarchy) 1 service', '$(type-hierarchy) 2 services']);
  expect(titles('defineBuilderConfig();')).toEqual(['$(type-hierarchy) Show Dependency Graph']);
  const [first, second] = known;
  if (first === undefined || second === undefined) return expect.fail('two containers');
  expect(titles('defineBuilderConfig();', [first, { ...second, place: { file: '/x/a.ts', start: 0, end: 9 } }])).toEqual(['$(type-hierarchy) 2 services']);
  expect(titles('defineBuilderConfig();', [{ ...first, place: { file: '/x/b.ts', start: 0, end: 9 } }])).toEqual(['$(type-hierarchy) Show Dependency Graph']);
});
