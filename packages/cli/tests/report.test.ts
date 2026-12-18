import { describe, it, expect } from 'vitest';
import * as ts from 'typescript';
import path from 'node:path';
import { Analyzer } from '../../core/src/analyzer/Analyzer.js';
import { parseArgs, buildJsonReport, findUsageError } from '../src/report';

// buildJsonReport cases build a TypeScript program in process. One took 2.1 s under TypeScript 6
// with the packages tested in parallel (CI run 47130680274, job "TypeScript 6 (Node 22)", `pnpm test`).
const TEST_TIMEOUT = 30_000;

describe('CLI report — parseArgs', () => {
  it('parses --project and its value', () => {
    expect(parseArgs(['--project', './tsconfig.build.json'])).toEqual({
      project: './tsconfig.build.json',
      json: false,
      graph: false,
      mermaid: false,
      tokensManifest: undefined,
      contractVersion: undefined,
      explain: undefined,
      container: undefined,
      retentionReport: false,
      allowEmpty: false,
      help: false,
    });
  });

  it('parses -p as a shorthand for --project', () => {
    expect(parseArgs(['-p', 'tsconfig.json'])).toEqual({ project: 'tsconfig.json', json: false, graph: false, mermaid: false, tokensManifest: undefined, contractVersion: undefined, explain: undefined, container: undefined, retentionReport: false, allowEmpty: false, help: false });
  });

  it('parses --json', () => {
    expect(parseArgs(['--json'])).toEqual({ project: undefined, json: true, graph: false, mermaid: false, tokensManifest: undefined, contractVersion: undefined, explain: undefined, container: undefined, retentionReport: false, allowEmpty: false, help: false });
  });

  it('parses --project and --json together, in either order', () => {
    expect(parseArgs(['--json', '--project', 'a.json'])).toEqual({ project: 'a.json', json: true, graph: false, mermaid: false, tokensManifest: undefined, contractVersion: undefined, explain: undefined, container: undefined, retentionReport: false, allowEmpty: false, help: false });
    expect(parseArgs(['--project', 'a.json', '--json'])).toEqual({ project: 'a.json', json: true, graph: false, mermaid: false, tokensManifest: undefined, contractVersion: undefined, explain: undefined, container: undefined, retentionReport: false, allowEmpty: false, help: false });
  });

  it('defaults to no project override and non-json when nothing is passed', () => {
    expect(parseArgs([])).toEqual({ project: undefined, json: false, graph: false, mermaid: false, tokensManifest: undefined, contractVersion: undefined, explain: undefined, container: undefined, retentionReport: false, allowEmpty: false, help: false });
  });
});

describe('CLI report — buildJsonReport', { timeout: TEST_TIMEOUT }, () => {
  const createProgram = (fileName: string, fileContent: string) => {
    const compilerHost = ts.createCompilerHost({});
    const originalGetSourceFile = compilerHost.getSourceFile;
    compilerHost.getSourceFile = (name, languageVersion) => {
      if (name === fileName) return ts.createSourceFile(fileName, fileContent, languageVersion);
      return originalGetSourceFile(name, languageVersion);
    };
    return ts.createProgram([fileName], {}, compilerHost);
  };

  it('reports ok: true and an empty errors array when there are no errors', () => {
    const report = buildJsonReport([], '/project');
    expect(report).toEqual({ schemaVersion: 1, ok: true, errorCount: 0, errors: [] });
  });

  it('reports ok: false with structured file/line/column/type/message per error', () => {
    const cwd = path.resolve('report-fixture');
    const fileName = path.join(cwd, 'src/container.ts').replace(/\\/g, '/');
    const source = `
      import { definePartialConfig } from '@djodjonx/neosyringe';
      class Repository {}
      class UserService {
        constructor(private repo: Repository) {}
      }
      export const partial = definePartialConfig({
        injections: [{ token: UserService }]
      });
    `;
    const program = createProgram(fileName, source);
    const analyzer = new Analyzer(program, { root: process.cwd(), validation: 'strict' });
    const errors = analyzer.extractAllErrors();
    expect(errors.length).toBeGreaterThan(0);

    const report = buildJsonReport(errors, cwd);
    expect(report.ok).toBe(false);
    expect(report.errorCount).toBe(errors.length);
    expect(report.errors[0]).toMatchObject({
      file: 'src/container.ts', // relative to cwd, with portable JSON separators
      type: 'missing',
    });
    expect(report.errors[0].line).toBeGreaterThan(0);
    expect(report.errors[0].column).toBeGreaterThan(0);
    expect(report.errors[0].message).toContain('Repository');
  });
});

function usage(argv: string[]): string | undefined {
  return findUsageError(argv, parseArgs(argv));
}

describe('CLI report — unknown arguments', () => {
  it('equals form refused', () => {
    expect(usage(['--project=tsconfig.build.json']) ?? '').toContain('Write --project tsconfig.build.json');
    expect(usage(['--foo=1'])).toBe('unknown argument --foo=1.');
  });

  it('unknown flag first and last', () => {
    expect(usage(['--strict']) ?? '').toContain('--strict');
    expect(usage(['--strict', '-p', 'x']) ?? '').toContain('--strict');
    expect(usage(['-p', 'x', '--strict']) ?? '').toContain('--strict');
  });

  it('positional refused, consumed value accepted', () => {
    expect(usage(['extra.ts']) ?? '').toContain('extra.ts');
    expect(usage(['--explain', 'Token'])).toBeUndefined();
  });

  it('refuses -p without a value', () => {
    expect(usage(['-p'])).toBe('-p needs a tsconfig path.');
    expect(usage(['-p', '--json'])).toBe('-p needs a tsconfig path.');
    expect(usage(['--project'])).toBe('--project needs a tsconfig path.');
    expect(usage(['--project', '--json'])).toBe('--project needs a tsconfig path.');
  });

  it('refuses tokens-manifest and contract-version without a value', () => {
    expect(usage(['--tokens-manifest'])).toBe('--tokens-manifest needs a value.');
    expect(usage(['--contract-version'])).toBe('--contract-version needs a value.');
    expect(usage(['--tokens-manifest', '--contract-version', 'v1'])).toBe('--tokens-manifest needs a value.');
    expect(usage(['--contract-version', '--json'])).toBe('--contract-version needs a value.');
  });

  it('graph followed by -p parses the project', () => {
    expect(parseArgs(['--graph', '-p', 'tsconfig.json'])).toMatchObject({ graph: true, project: 'tsconfig.json' });
    expect(parseArgs(['--graph', 'g.html']).graph).toBe('g.html');
    expect(parseArgs(['--graph']).graph).toBe(true);
  });

  it('documented command lines accepted', () => {
    const lines = [
      [],
      ['--help'],
      ['--json'],
      ['--graph'],
      ['--graph', 'out/graph.html'],
      ['--mermaid'],
      ['--explain', 'UserRepository'],
      ['--explain', 'UserRepository', '--container', 'AppContainer', '--json'],
      ['--json', '--retention-report', 'retention.json'],
      ['--retention-report', 'retention.json'],
      ['--retention-report'],
      ['--retention-report', '-p', 'tsconfig.json'],
      ['-p', 'tsconfig.json'],
      ['--project', 'tsconfig.json'],
      ['--allow-empty'],
      ['--tokens-manifest', 'dist/tokens-manifest.json', '--contract-version', 'tokens-v1'],
    ];
    for (const argv of lines) expect(usage(argv), JSON.stringify(argv)).toBeUndefined();
  });
});
