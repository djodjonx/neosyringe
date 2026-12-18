import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import { Analyzer } from '../../src/analyzer/Analyzer';
import { collectResolutionUsages } from '../../src/analyzer/collectors/resolutionUsages';
import { snapshotFor } from '../../src/analyzer/snapshot';
import type { DependencyGraph } from '../../src/analyzer/types';
import { writeTokensManifest } from '../../src/generator/tokensManifest';
import { resolveProjectConfig } from '../../src/resolveProjectConfig';
import { createFastProgram, warmLibCache } from '../fastProgram';

// Issue #319. The analysis gets its root and its validation mode from the caller, in one `AnalysisContext`. Nothing is
// ambient: two roots in one process keep their own ids, and a call without a context is refused, at compile time and at run time.

const here = path.dirname(fileURLToPath(import.meta.url));
const neosyringeEntry = path.resolve(here, '../../../neosyringe/src/index.ts');
const scratch: string[] = [];

// The context as the new surface types it. The entries below are read through loose signatures so this file compiles on
// the source it is red against: the assertions, not the compiler, tell the old surface from the new one.
interface AnalysisContext {
  root: string;
  validation: 'strict' | 'compatible';
}
const snapshotWith = snapshotFor as unknown as (program: ts.Program, context: AnalysisContext) => unknown;
const usagesWith = collectResolutionUsages as unknown as (
  sourceFile: ts.SourceFile,
  checker: ts.TypeChecker,
  context: AnalysisContext,
) => unknown;
const manifestWith = writeTokensManifest as unknown as (input: unknown, context: AnalysisContext) => unknown;

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const TOKENS = `
export class Logger {
  line(): string { return 'log'; }
}
export class Clock {
  now(): number { return 1; }
}
`;

const APP = `
import { defineBuilderConfig } from '@djodjonx/neosyringe';
import { Clock, Logger } from './tokens';

export const first = defineBuilderConfig({ name: 'First', injections: [{ token: Logger }] });
export const second = defineBuilderConfig({ name: 'Second', injections: [{ token: Clock }] });
`;

/** A project on disk: same files whatever the folder, so two of them differ by their root only. */
function writeProject(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'neosyringe-ctx-'));
  scratch.push(root);
  const src = path.join(root, 'src');
  mkdirSync(src, { recursive: true });
  writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'fixture-app', version: '1.0.0' }));
  writeFileSync(path.join(root, 'tsconfig.json'), JSON.stringify({
    compilerOptions: {
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'bundler',
      strict: true,
      rootDir: 'src',
      baseUrl: '.',
      skipLibCheck: true,
      lib: ['ES5'],
      types: [],
      paths: { '@djodjonx/neosyringe': [neosyringeEntry] },
    },
    include: ['src'],
  }));
  writeFileSync(path.join(src, 'tokens.ts'), TOKENS);
  writeFileSync(path.join(src, 'app.ts'), APP);
  return root;
}

function programOf(root: string): ts.Program {
  const resolved = resolveProjectConfig(root);
  return createFastProgram(resolved.fileNames, resolved.options);
}

function contextOf(root: string): AnalysisContext {
  return { root, validation: 'strict' };
}

/** Every token id and registration id of the graphs, in a stable order. */
function identities(graphs: readonly DependencyGraph[]): { tokens: string[]; registrations: string[] } {
  const tokens = new Set<string>();
  const registrations = new Set<string>();
  for (const graph of graphs) {
    for (const [tokenId, node] of graph.nodes) {
      tokens.add(tokenId);
      if (node.service.registrationId) registrations.add(node.service.registrationId);
    }
  }
  return { tokens: [...tokens].sort(), registrations: [...registrations].sort() };
}

describe('AnalysisContext, issue #319', () => {
  it('two roots in one process keep their own ids', () => {
    warmLibCache();
    const rootA = writeProject();
    const rootB = writeProject();
    const programA = programOf(rootA);
    const programB = programOf(rootB);

    const aloneB = identities(new Analyzer(programB, contextOf(rootB)).extractAll());

    // B is analysed inside the loop over A's result: the root of A must not leak into B, nor B's into A.
    const seenA: DependencyGraph[] = [];
    let insideB: ReturnType<typeof identities> | undefined;
    for (const graph of new Analyzer(programA, contextOf(rootA)).extractAll()) {
      seenA.push(graph);
      insideB ??= identities(new Analyzer(programB, contextOf(rootB)).extractAll());
    }
    expect(seenA.length).toBeGreaterThan(0);
    const inA = identities(seenA);

    expect(inA.registrations.length).toBeGreaterThan(0);
    for (const id of [...inA.registrations, ...(insideB?.registrations ?? [])]) {
      expect(id).toMatch(/^src\/(app|tokens)\.ts:\d+/);
      expect(id).not.toMatch(/(^|\/)(a|b|\.\.)\//);
    }
    expect(inA.tokens.length).toBeGreaterThan(0);
    expect(inA.tokens).toEqual(insideB?.tokens);
    expect(inA.registrations).toEqual(insideB?.registrations);
    expect(insideB).toEqual(aloneB);
  });

  it('an empty or missing root throws a TypeError naming the root', () => {
    warmLibCache();
    const root = writeProject();
    const program = programOf(root);
    const sourceFile = program.getSourceFile(path.join(root, 'src', 'app.ts').replace(/\\/g, '/'));
    if (!sourceFile) throw new Error('missing fixture file');
    const input = { program, packageRoot: root, contractVersion: '1' };
    const refused = new TypeError('AnalysisContext.root is required');

    const bad: unknown[] = [{ root: '', validation: 'strict' }, { root: '' }, {}, { validation: 'strict' }, undefined];
    for (const context of bad) {
      const label = JSON.stringify(context) ?? 'undefined';
      expect(() => new Analyzer(program, context as AnalysisContext), `new Analyzer ${label}`).toThrow(refused);
      expect(() => snapshotWith(program, context as AnalysisContext), `snapshotFor ${label}`).toThrow(refused);
      expect(
        () => usagesWith(sourceFile, program.getTypeChecker(), context as AnalysisContext),
        `collectResolutionUsages ${label}`,
      ).toThrow(refused);
      expect(() => manifestWith(input, context as AnalysisContext), `writeTokensManifest ${label}`).toThrow(refused);
    }
    // The error is a TypeError, not an Error that happens to carry the text.
    expect(() => new Analyzer(program, {} as AnalysisContext)).toThrow(TypeError);
  });

  it('calls without a context do not compile', () => {
    // TypeScript names every file with `/`: the virtual file is named the same way, so the host and the program agree on it.
    const virtual = path.join(here, 'analysisContextCalls.ts').replace(/\\/g, '/');
    const source = [
      "import type * as ts from 'typescript';",
      "import { Analyzer } from '../../src/analyzer/Analyzer';",
      "import { collectResolutionUsages } from '../../src/analyzer/collectors/resolutionUsages';",
      "import { snapshotFor } from '../../src/analyzer/snapshot';",
      "import { writeTokensManifest } from '../../src/generator/tokensManifest';",
      'declare const program: ts.Program;',
      'declare const sourceFile: ts.SourceFile;',
      'declare const checker: ts.TypeChecker;',
      'declare const input: Parameters<typeof writeTokensManifest>[0];',
      'new Analyzer(program);',
      "new Analyzer(program, { validation: 'strict' });",
      'snapshotFor(program);',
      "snapshotFor(program, 'strict');",
      'collectResolutionUsages(sourceFile, checker);',
      'writeTokensManifest(input);',
      '',
    ].join('\n');
    const options: ts.CompilerOptions = {
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      types: [],
    };
    const host = ts.createCompilerHost(options);
    const read = host.getSourceFile.bind(host);
    host.getSourceFile = (name, languageVersion, onError, shouldCreate) =>
      name === virtual ? ts.createSourceFile(name, source, languageVersion, true) : read(name, languageVersion, onError, shouldCreate);
    const fileExists = host.fileExists.bind(host);
    host.fileExists = (name) => name === virtual || fileExists(name);
    const program = ts.createProgram([virtual], options, host);
    const fixture = program.getSourceFile(virtual);
    if (!fixture) throw new Error('missing fixture');

    const codes = new Map<number, string>();
    for (const diagnostic of [...program.getSyntacticDiagnostics(fixture), ...program.getSemanticDiagnostics(fixture)]) {
      const line = fixture.getLineAndCharacterOfPosition(diagnostic.start ?? 0).line + 1;
      codes.set(line, `TS${diagnostic.code}`);
    }
    const line = (text: string): number => source.split('\n').indexOf(text) + 1;
    expect(Object.fromEntries(codes)).toEqual({
      [line('new Analyzer(program);')]: 'TS2554',
      [line("new Analyzer(program, { validation: 'strict' });")]: 'TS2345',
      [line('snapshotFor(program);')]: 'TS2554',
      [line("snapshotFor(program, 'strict');")]: 'TS2345',
      [line('collectResolutionUsages(sourceFile, checker);')]: 'TS2554',
      [line('writeTokensManifest(input);')]: 'TS2554',
    });
  }, 60_000);
});
