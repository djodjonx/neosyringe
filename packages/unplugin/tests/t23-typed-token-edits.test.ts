import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import ts from 'typescript';
import { TSContext } from '@djodjonx/neosyringe-core/context';
import { collectUseSiteEdits, type SourceEdit } from '../src/useInterfaceTransform';

/**
 * E17-P19. The typed rewrite of the ts-patch Program (`"id" as string & {...}`) is a cast: tsc erases it, so the JavaScript
 * a consumer emits is the one of the plain rewrite the bundler path writes (`"id"`).
 */

const NEO_STUB = [
  'export function defineBuilderConfig(config: object): object { return config; }',
  'export function useInterface<T>(): T { return null!; }',
  'export function useProperty<T>(type: unknown, name: string): T { return null!; }',
  '',
].join('\n');

const APP = [
  "import { defineBuilderConfig, useInterface, useProperty } from '@djodjonx/neosyringe';",
  'export interface Clock { now(): number }',
  'export interface Repo<T> { get(): T }',
  'export class Api { constructor(public secret: string) {} }',
  'export const direct = useInterface<Clock>();',
  'export const nested = useInterface<Repo<Clock>>();',
  "export const property = useProperty<string>(Api, 'secret');",
  'export const listed = [useInterface<Clock>(), useInterface<Repo<Repo<Clock>>>()];',
  "export const inCall = ((token: unknown) => token)(useProperty<number>(Api, 'secret'));",
  "export const bare = useProperty(Api, 'secret');",
  'export const config = defineBuilderConfig({ token: useInterface<Clock>() });',
  '',
].join('\n');

function applyEdits(code: string, edits: readonly SourceEdit[]): string {
  let result = code;
  for (const edit of [...edits].sort((a, b) => b.start - a.start)) {
    result = result.slice(0, edit.start) + edit.text + result.slice(edit.end);
  }
  return result;
}

const javascriptOf = (text: string): string =>
  ts.transpileModule(text, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;

describe('E17-P19 the typed rewrite emits the same JavaScript', () => {
  let dir = '';
  let plain: SourceEdit[] = [];
  let typed: SourceEdit[] = [];

  beforeAll(() => {
    dir = mkdtempSync(path.join(tmpdir(), 't23-typed-edits-'));
    TSContext.projectRoot = dir;
    writeFileSync(path.join(dir, 'neo-stub.ts'), NEO_STUB);
    writeFileSync(path.join(dir, 'app.ts'), APP);
    const program = ts.createProgram([path.join(dir, 'app.ts')], {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      strict: true,
      noLib: true,
      types: [],
      baseUrl: dir,
      paths: { '@djodjonx/neosyringe': ['./neo-stub.ts'] },
    });
    const file = program.getSourceFile(path.join(dir, 'app.ts'));
    if (!file) throw new Error('app.ts is missing from the program');
    plain = collectUseSiteEdits(file, program.getTypeChecker());
    typed = collectUseSiteEdits(file, program.getTypeChecker(), undefined, { typed: true });
  });

  afterAll(() => {
    TSContext.reset();
    rmSync(dir, { recursive: true, force: true });
  });

  it('E17-P19 interface, nested, property and listed tokens give the JavaScript of the plain rewrite', () => {
    const typedText = applyEdits(APP, typed);
    const plainText = applyEdits(APP, plain);
    expect(typedText, 'the typed text is not the plain text').not.toBe(plainText);
    expect(typedText).toContain(" as string & { __brand: 'InterfaceToken'; __type: Repo<Repo<Clock>> }");
    expect(typedText).toMatch(/as string & \{ __brand: 'PropertyToken'; __type: string; __class: unknown; __name: "secret" \}/);
    // A `useProperty` with no type argument is written with an `unknown` value type, in one edit.
    expect(typedText).toContain('as string & { __brand: \'PropertyToken\'; __type: unknown; __class: unknown; __name: "secret" };');
    expect(javascriptOf(typedText)).toBe(javascriptOf(plainText));
  });

  it('E17-P19 the default (no option) is the plain rewrite: one edit per marker, the bare id', () => {
    expect(plain.length).toBe(8);
    expect(plain.every((edit) => /^"[^"]+"$/.test(edit.text))).toBe(true);
    // Two edits around the type argument of a marker, and one edit for the marker that has no type argument.
    expect(typed.length).toBe(plain.length * 2 - 1);
  });
});
