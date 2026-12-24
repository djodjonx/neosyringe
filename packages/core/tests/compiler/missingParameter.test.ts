import { createRequire } from 'node:module';
import * as ts from 'typescript';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { fixHintOf, fixHintOfError } from '../../src/analyzer/errors/actionableDiagnostic';
import { Analyzer } from '../../src/analyzer/index';
import { createClassicBinding } from '../../src/bindings/typescript-classic';
import { createNativeBinding, type NativeBinding } from '../../src/bindings/typescript-native';
import type { ProgramView } from '../../src/compiler';
import type { DiagnosticReason } from '../../src/model/graph';
import { removeProjects, writeProject } from '../helpers/unresolvedProject';

// Acceptance line -> test: A12 bindings. The 5.9, 6.0 and 7.1 jobs run this folder.

let native: NativeBinding;
beforeAll(async () => {
  const [sync, ast, is, fs] = await Promise.all([
    import('typescript-native/sync'),
    import('typescript-native/ast'),
    import('typescript-native/ast/is'),
    import('typescript-native/fs'),
  ]);
  const { version } = createRequire(import.meta.url)('typescript-native/package.json') as { version: string };
  native = createNativeBinding({ sync, ast, is, fs, version });
});
afterAll(() => native.close());

const opened: ProgramView[] = [];
afterEach(() => {
  for (const view of opened.splice(0)) view.close();
  removeProjects();
});

/** One container per reason, so that each error names one class. */
const CONTAINER = [
  "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
  "import Clock from './clock.js';",
  'interface Item { id: number }',
  'class Text { constructor(public p: string) {} }',
  'class Items { constructor(public p: Item[]) {} }',
  'class Literal { constructor(public p: { url: string }) {} }',
  'class Literals { constructor(public p: { url: string }[]) {} }',
  'class Dated { constructor(public p: Clock) {} }',
  'export const app = defineBuilderConfig({',
  "  name: 'App',",
  '  injections: [{ token: Text }, { token: Items }, { token: Literal }, { token: Literals }, { token: Dated }],',
  '});',
  '',
].join('\n');

describe('a parameter nothing provides, on both bindings', () => {
  it('bindings', () => {
    const root = writeProject({ 'src/clock.ts': 'export default class Clock {}\n', 'src/container.ts': CONTAINER });
    const reason = (code: 'NEO_MISSING_PROVIDER' | 'NEO_TOKEN_UNSUPPORTED', name: 'primitive' | 'array' | 'object-literal', param: string, owner: string) =>
      fixHintOf({ code, reason: name as DiagnosticReason, ...({ paramName: param, className: owner } as object) });
    const expected = [
      ["Missing injection: 'Array' required by 'Items' is not registered in this builder nor its parents/extends", reason('NEO_MISSING_PROVIDER', 'array', 'p', 'Items')],
      ["Missing injection: 'Clock' required by 'Dated' is not registered in this builder nor its parents/extends", fixHintOf({ code: 'NEO_MISSING_PROVIDER', token: 'Clock', chain: ['Dated', 'Clock'] })],
      ["Missing injection: 'string' required by 'Text' is not registered in this builder nor its parents/extends", reason('NEO_MISSING_PROVIDER', 'primitive', 'p', 'Text')],
      ["NEO_TOKEN_UNSUPPORTED: anonymous-object, parameter 'p' of 'Literal'", reason('NEO_TOKEN_UNSUPPORTED', 'object-literal', 'p', 'Literal')],
      ["NEO_TOKEN_UNSUPPORTED: anonymous-object, parameter 'p' of 'Literals'", reason('NEO_TOKEN_UNSUPPORTED', 'object-literal', 'p', 'Literals')],
    ];
    for (const [kind, binding] of [['classic', createClassicBinding(ts)], ['native', native]] as const) {
      const view = binding.openView(binding.resolveProject({ cwd: root }));
      opened.push(view);
      const seen = new Analyzer(view, { root, validation: 'strict' })
        .extractAllErrors()
        .map((error) => [error.message, fixHintOfError(error)])
        .sort((left, right) => left[0]!.localeCompare(right[0]!));
      expect(seen, kind).toEqual(expected);
    }
    // Each reason names the class and the parameter of its own error.
    expect(new Set(expected.map(([, fix]) => fix)).size).toBe(expected.length);
  }, 120_000);
});
