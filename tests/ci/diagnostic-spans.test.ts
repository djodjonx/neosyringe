import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { Analyzer, toTsDiagnostic, type AnalysisError } from '../../packages/core/src/analyzer/index';
import { measure } from '../../scripts/ci/lib/architecture.mjs';
import { GOLDEN_ROOT, goldenCases, storedPath } from '../e2e/helpers/golden-corpus';
import { programOf } from '../e2e/helpers/golden-outputs';
import { holdsCompilerObject, located } from '../e2e/helpers/plain-error';

// #326: an `AnalysisError` is plain data. Acceptance line -> test (`describe::test`):
// A1 diagnostic spans::reading error.node is a type error
// A2 diagnostic spans::graph errors round-trip through JSON
// A3 diagnostic spans::first and last character keep position
// A4 diagnostic spans::toTsDiagnostic is in the classic binding
// #326 part 2, line 5: diagnostic spans::the model imports no TypeScript type

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SLOW = 180_000;

/** The errors of one corpus case, from the real analyzer. `diag-NEO_CLOSED_REQUIRES_STRICT` is the one case read in compatible mode. */
function errorsOf(name: string): AnalysisError[] {
  const golden = goldenCases().find((candidate) => candidate.name === name);
  if (golden === undefined) throw new Error(`no corpus case ${name}`);
  const validation = name === 'diag-NEO_CLOSED_REQUIRES_STRICT' ? 'compatible' : 'strict';
  return new Analyzer(programOf(golden), { root: GOLDEN_ROOT, validation }).extractAllErrors();
}

/** The errors the graphs of one case hold, when the analyzer builds them. */
function graphErrorsOf(name: string): AnalysisError[] {
  const golden = goldenCases().find((candidate) => candidate.name === name);
  if (golden === undefined) throw new Error(`no corpus case ${name}`);
  try {
    const graphs = new Analyzer(programOf(golden), { root: GOLDEN_ROOT, validation: 'strict' }).extractAll();
    return graphs.flatMap((graph) => graph.errors ?? []);
  } catch {
    // A case the analyzer refuses has no graph: its errors are read from `extractAllErrors`.
    return [];
  }
}

function positionRow(error: AnalysisError): { file: string; start: number; length: number; line: number; character: number } {
  const { origin, line, character } = located(error);
  return { file: storedPath(origin.file), start: origin.start, length: origin.length, line, character };
}

function diagnosticCases(): string[] {
  return goldenCases().filter((golden) => golden.kind === 'diagnostic').map((golden) => golden.name);
}

describe('diagnostic spans', () => {
  it('reading error.node is a type error', { timeout: SLOW }, () => {
    // The probe lives in memory, at a path beside the fixtures: the root typecheck of the tests must not read it.
    const file = path.join(repo, 'tests/ci/fixtures/diagnostic-spans/error-node.ts');
    const probe = [
      "import type { AnalysisError, SourceOrigin } from '../../../../packages/core/src/model/graph';",
      'declare const error: AnalysisError;',
      '// The two compiler fields are gone: each of the next two reads is TS2339.',
      'export const node = error.node;',
      'export const sourceFile = error.sourceFile;',
      '// The three plain fields are required: each of the next three reads compiles with no `undefined`.',
      'export const origin: SourceOrigin = error.origin;',
      'export const line: number = error.line;',
      'export const character: number = error.character;',
      '',
    ].join('\n');
    const options: ts.CompilerOptions = {
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
    };
    const host = ts.createCompilerHost(options);
    const read = host.getSourceFile.bind(host);
    host.getSourceFile = (name, languageVersion, onError, shouldCreate) =>
      path.resolve(name) === file ? ts.createSourceFile(name, probe, languageVersion, true) : read(name, languageVersion, onError, shouldCreate);
    const program = ts.createProgram([file], options, host);
    const source = program.getSourceFile(file);
    if (source === undefined) throw new Error('the probe is not in the program');
    const found = program.getSemanticDiagnostics(source).map((diagnostic) => ({
      code: diagnostic.code,
      text: source.text.slice(diagnostic.start ?? 0, (diagnostic.start ?? 0) + (diagnostic.length ?? 0)),
    }));
    // Only the two compiler fields fail, each with TS2339; the three plain fields read as `SourceOrigin` and `number`.
    expect(found).toEqual([
      { code: 2339, text: 'node' },
      { code: 2339, text: 'sourceFile' },
    ]);
  });

  it('graph errors round-trip through JSON', { timeout: SLOW }, () => {
    // Zero errors: a case with no diagnostic.
    const none = goldenCases().find((golden) => golden.kind === 'config' && errorsOf(golden.name).length === 0);
    expect(none, 'a corpus case with zero errors').toBeDefined();
    const zero = errorsOf(none?.name ?? '');
    expect(JSON.parse(JSON.stringify(zero))).toEqual([]);

    // Many errors: every diagnostic case, from the analyzer and from the graphs.
    const many = [...diagnosticCases().flatMap(errorsOf), ...diagnosticCases().flatMap(graphErrorsOf)];
    expect(many.length).toBeGreaterThan(10);
    // A compiler object has a parent link: it cannot round-trip. The plain error holds neither key.
    expect(many.filter(holdsCompilerObject).length).toBe(0);
    expect(JSON.parse(JSON.stringify(many))).toEqual(many);
  });

  it('first and last character keep position', { timeout: SLOW }, () => {
    // Offset 0: the error spans the whole first statement.
    const atZero = errorsOf('diag-NEO_CONFIG_UNSUPPORTED');
    expect(atZero.map(positionRow))
      .toEqual([{ file: 'sources/diag-NEO_CONFIG_UNSUPPORTED/container.ts', start: 0, length: 73, line: 0, character: 0 }]);
    // The last character: the file has no final newline and the error starts at its end (offset 183 of 183).
    const atEnd = errorsOf('edge-end-of-file');
    expect(atEnd.map(positionRow))
      .toEqual([{ file: 'sources/edge-end-of-file/container.ts', start: 183, length: 0, line: 2, character: 98 }]);
    const text = readFileSync(path.join(GOLDEN_ROOT, 'sources/edge-end-of-file/container.ts'), 'utf8');
    expect(text.length).toBe(183);
    expect(text.endsWith('\n')).toBe(false);
    // Neither error holds a compiler object.
    expect([...atZero, ...atEnd].filter(holdsCompilerObject).length).toBe(0);
  });

  it('toTsDiagnostic is in the classic binding', { timeout: SLOW }, () => {
    const binding = path.join(repo, 'packages/core/src/bindings/typescript-classic/tsDiagnostic.ts');
    expect(existsSync(binding), 'bindings/typescript-classic/tsDiagnostic.ts').toBe(true);
    expect(existsSync(path.join(repo, 'packages/core/src/analyzer/tsDiagnostic.ts')), 'analyzer/tsDiagnostic.ts is deleted').toBe(false);
    const report = measure(repo);
    expect(report.typescriptImports.filter((file) => file.endsWith('tsDiagnostic.ts'))).toEqual([]);
    expect(report.layerViolations).toEqual([]);

    // The converter reads the span of `origin`, with the signature it had.
    const [error] = errorsOf('diag-NEO_DUPLICATE_PROVIDER');
    const { origin, line, character } = located(error);
    const golden = goldenCases().find((candidate) => candidate.name === 'diag-NEO_DUPLICATE_PROVIDER');
    if (golden === undefined) throw new Error('no duplicate case in the corpus');
    const sourceFile = programOf(golden).getSourceFile(origin.file);
    if (sourceFile === undefined) throw new Error('the case file is not in the program');
    const diagnostic = toTsDiagnostic(ts, error, sourceFile);
    expect({ start: diagnostic.start, length: diagnostic.length }).toEqual({ start: origin.start, length: origin.length });
    expect(sourceFile.getLineAndCharacterOfPosition(diagnostic.start ?? -1)).toEqual({ line, character });
  });

  it('the model imports no TypeScript type', { timeout: SLOW }, () => {
    const inModel = measure(repo).typescriptImports.filter((file) => file.startsWith('packages/core/src/model/'));
    expect(inModel).toEqual([]);
  });
});
