import { describe, it, expect } from 'vitest';
import * as ts from 'typescript';
import path from 'node:path';
import { Analyzer } from '../../core/src/analyzer/Analyzer.js';
import { parseArgs, buildJsonReport, findUsageError } from '../src/report';

describe('CLI report — argument validation', () => {
  function error(argv: string[]) {
    return findUsageError(argv, parseArgs(argv));
  }

  it.each([
    [['--project=tsconfig.build.json'], 'Write --project tsconfig.build.json'],
    [['--strict'], 'unknown argument --strict'],
    [['--json', '--strict'], 'unknown argument --strict'],
    [['extra.ts'], 'unknown argument extra.ts'],
    [['--project', 'tsconfig.json', 'extra.ts'], 'unknown argument extra.ts'],
    [['--unknown=value'], 'unknown argument --unknown=value'],
  ] as const)('names the refused argument %j', (argv, expected) => {
    expect(error([...argv])).toContain(expected);
  });

  it.each(['-p', '--project', '--tokens-manifest', '--contract-version', '--explain', '--container'])(
    'refuses missing values for %s',
    (flag) => {
      expect(error([flag])).toContain(`${flag} needs`);
      expect(error([flag, '--json'])).toContain(`${flag} needs`);
    },
  );

  it('keeps the graph default when a short flag follows it', () => {
    const argv = ['--graph', '-p', 'tsconfig.json'];
    expect(error(argv)).toBeUndefined();
    expect(parseArgs(argv)).toMatchObject({ graph: true, project: 'tsconfig.json' });
  });

  it('accepts spaced values and supported free-standing switches', () => {
    expect(error(['--json', '--project', 'tsconfig.json', '--graph', 'out.html'])).toBeUndefined();
    expect(error(['--mermaid', '--tokens-manifest', 'out.json', '--contract-version', 'v1'])).toBeUndefined();
    expect(error(['--explain', 'Token', '--container', 'App'])).toBeUndefined();
    expect(error(['--retention-report', 'out.json'])).toBeUndefined();
  });
});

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
      help: false,
    });
  });

  it('parses -p as a shorthand for --project', () => {
    expect(parseArgs(['-p', 'tsconfig.json'])).toEqual({ project: 'tsconfig.json', json: false, graph: false, mermaid: false, tokensManifest: undefined, contractVersion: undefined, explain: undefined, container: undefined, retentionReport: false, help: false });
  });

  it('parses --json', () => {
    expect(parseArgs(['--json'])).toEqual({ project: undefined, json: true, graph: false, mermaid: false, tokensManifest: undefined, contractVersion: undefined, explain: undefined, container: undefined, retentionReport: false, help: false });
  });

  it('parses --project and --json together, in either order', () => {
    expect(parseArgs(['--json', '--project', 'a.json'])).toEqual({ project: 'a.json', json: true, graph: false, mermaid: false, tokensManifest: undefined, contractVersion: undefined, explain: undefined, container: undefined, retentionReport: false, help: false });
    expect(parseArgs(['--project', 'a.json', '--json'])).toEqual({ project: 'a.json', json: true, graph: false, mermaid: false, tokensManifest: undefined, contractVersion: undefined, explain: undefined, container: undefined, retentionReport: false, help: false });
  });

  it('defaults to no project override and non-json when nothing is passed', () => {
    expect(parseArgs([])).toEqual({ project: undefined, json: false, graph: false, mermaid: false, tokensManifest: undefined, contractVersion: undefined, explain: undefined, container: undefined, retentionReport: false, help: false });
  });
});

describe('CLI report — buildJsonReport', () => {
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
    const analyzer = new Analyzer(program);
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
