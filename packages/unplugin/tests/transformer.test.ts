import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as ts from 'typescript';
import { Analyzer } from '@djodjonx/neosyringe-core/analyzer';
import { Generator, GraphValidator } from '@djodjonx/neosyringe-core/generator';

vi.mock('@djodjonx/neosyringe-core/analyzer', async () => {
  const actual = await vi.importActual<typeof import('@djodjonx/neosyringe-core/analyzer')>(
    '@djodjonx/neosyringe-core/analyzer',
  );
  return {
    ...actual,
    Analyzer: vi.fn().mockImplementation(() => ({
      extract: vi.fn().mockReturnValue({ nodes: new Map(), errors: [] }),
    })),
    HashUtils: {
      generateTokenId: vi.fn().mockReturnValue('IService_abc123'),
    },
  };
});

vi.mock('@djodjonx/neosyringe-core/generator', async () => {
  // The name pool and the registry of shared helpers are plain data the session builds for every file: they are not what this test replaces.
  const actual = await vi.importActual<typeof import('@djodjonx/neosyringe-core/generator')>(
    '@djodjonx/neosyringe-core/generator',
  );
  return {
    NamePool: actual.NamePool,
    ModuleHelpers: actual.ModuleHelpers,
    reservedNamesOf: actual.reservedNamesOf,
    snapshotOfFiles: actual.snapshotOfFiles,
    Generator: vi.fn().mockImplementation(() => ({
      generateRendered: vi.fn().mockReturnValue({ code: 'class __CatsContainer__ {}', copies: [] }),
      generateInstantiation: vi.fn().mockReturnValue('new __CatsContainer__()'),
    })),
    GraphValidator: vi.fn().mockImplementation(() => ({
      validateAll: vi.fn().mockReturnValue({ valid: true, errors: [] }),
    })),
    resolveDebugFlag: vi.fn().mockReturnValue(true),
    resolveTestOverridesFlag: vi.fn().mockReturnValue(false),
  };
});

vi.mock('typescript', async (importOriginal) => {
  const actual = await importOriginal<typeof import('typescript')>();
  return {
    ...actual,
    createProgram: vi.fn(),
  };
});

function makeSourceFile(text: string, fileName = '/test/container.ts'): ts.SourceFile {
  return ts.createSourceFile(fileName, text, ts.ScriptTarget.ES2021, true, ts.ScriptKind.TS);
}

/**
 * The session reads the bindings of a file from `getSymbolsInScope`; the only thing these tests
 * need from it is that it exists. The real checker path is proven through the real plugin in t23-names.test.ts.
 */
const checkerDouble = { getSymbolsInScope: () => [] } as Partial<ts.TypeChecker> as ts.TypeChecker;

function makeProgram(sourceFiles: ts.SourceFile[] = []): ts.Program {
  return {
    getCompilerOptions: () => ({ target: ts.ScriptTarget.ES2021 }),
    getSourceFiles: () => sourceFiles,
    getTypeChecker: () => checkerDouble,
    getRootFileNames: () => sourceFiles.map(sf => sf.fileName),
    emit: vi.fn(),
    getGlobalDiagnostics: () => [],
    getCurrentDirectory: () => '/test',
  } as unknown as ts.Program;
}

/**
 * Helper to call the program transformer with ts-patch-like extras
 */
async function callTransformer(program: ts.Program, host?: ts.CompilerHost) {
  const { default: neoSyringeTransformer } = await import('../src/transformer');
  return neoSyringeTransformer(
    program,
    host,
    {},
    { ts } as any,
  );
}

describe('neoSyringeTransformer', () => {
  beforeEach(async () => {
    vi.resetAllMocks();

    // Default: Analyzer returns empty graph (no container found)
    vi.mocked(Analyzer).mockImplementation(function () {
      return {
        extract: vi.fn().mockReturnValue({ nodes: new Map(), errors: [] }),
        extractAll: vi.fn().mockReturnValue([]),
        extractForFile: vi.fn().mockReturnValue({ configs: new Map(), errors: [] }),
      };
    } as any);

    vi.mocked(GraphValidator).mockImplementation(function () {
      return { validateAll: vi.fn().mockReturnValue({ valid: true, errors: [] }) };
    } as any);

    vi.mocked(Generator).mockImplementation(function () {
      return {
        generateRendered: vi.fn().mockReturnValue({ code: 'class __CatsContainer__ {}', copies: [] }),
        generateInstantiation: vi.fn().mockReturnValue('new __CatsContainer__()'),
      };
    } as any);
  });

  it('returns the same program when no source files contain NeoSyringe APIs', async () => {
    const sf = makeSourceFile('const x = 1;');
    const program = makeProgram([sf]);

    const result = await callTransformer(program);

    // No transformation needed → same program returned
    expect(result).toBe(program);
  });

  it('returns the same program when defineBuilderConfig produces empty graph', async () => {
    vi.mocked(ts.createProgram).mockReturnValue(makeProgram());

    const code = 'export const container = defineBuilderConfig({ name: "C", injections: [] });';
    const sf = makeSourceFile(code);
    const program = makeProgram([sf]);

    const result = await callTransformer(program);

    // Empty graph → no transform → same program
    expect(result).toBe(program);
  });

  it('returns a new program when a container file is transformed', async () => {
    const code = 'export const container = defineBuilderConfig({ name: "C", injections: [] });';

    vi.mocked(Analyzer).mockImplementation(function () {
      return {
        extractForFile: vi.fn().mockReturnValue({ configs: new Map(), errors: [] }),
        extractAll: vi.fn().mockReturnValue([{
          nodes: new Map([['MyService_abc', {}]]),
          errors: [],
          defineBuilderConfigStart: code.indexOf('defineBuilderConfig'),
          defineBuilderConfigEnd: code.length - 1,
          variableStatementStart: 0,
        }]),
      };
    } as any);

    const sf = makeSourceFile(code);
    const originalProgram = makeProgram([sf]);
    const newProgram = makeProgram([]);
    vi.mocked(ts.createProgram).mockReturnValue(newProgram);

    const result = await callTransformer(originalProgram);

    expect(result).toBe(newProgram);
  });

  it('rebuilds once when the same file is listed twice', async () => {
    const code = 'export const container = defineBuilderConfig({ name: "C", injections: [] });';

    vi.mocked(Analyzer).mockImplementation(function () {
      return {
        extractForFile: vi.fn().mockReturnValue({ configs: new Map(), errors: [] }),
        extractAll: vi.fn().mockReturnValue([{
          nodes: new Map([['MyService_abc', {}]]),
          errors: [],
          defineBuilderConfigStart: code.indexOf('defineBuilderConfig'),
          defineBuilderConfigEnd: code.length - 1,
          variableStatementStart: 0,
        }]),
      };
    } as any);

    const sf = makeSourceFile(code);
    const program = {
      getCompilerOptions: () => ({ target: ts.ScriptTarget.ES2021 }),
      getSourceFiles: () => [sf, sf],
      getTypeChecker: () => checkerDouble,
      getRootFileNames: () => [sf.fileName],
      emit: vi.fn(),
      getCurrentDirectory: () => '/test',
    } as unknown as ts.Program;

    const finalProgram = makeProgram();
    vi.mocked(ts.createProgram).mockReturnValue(finalProgram);

    const result = await callTransformer(program);

    expect(vi.mocked(ts.createProgram)).toHaveBeenCalledTimes(1);
    expect(result).toBe(finalProgram);
  });

  it('throws when graph validation fails', async () => {
    const code = 'export const container = defineBuilderConfig({ name: "C", injections: [] });';

    vi.mocked(Analyzer).mockImplementation(function () {
      return {
        extractForFile: vi.fn().mockReturnValue({ configs: new Map(), errors: [] }),
        extractAll: vi.fn().mockReturnValue([{
          nodes: new Map([['MyService_abc', {}]]),
          errors: [],
          defineBuilderConfigStart: code.indexOf('defineBuilderConfig'),
          defineBuilderConfigEnd: code.length - 1,
          variableStatementStart: 0,
        }]),
      };
    } as any);

    const sf = makeSourceFile(code);
    vi.mocked(GraphValidator).mockImplementation(function () {
      return {
        validateAll: vi.fn().mockReturnValue({
          valid: false,
          errors: [{ type: 'missing', code: 'NEO_MISSING_PROVIDER', message: 'Missing dep', node: sf, sourceFile: sf, tokenId: 'A' }],
        }),
      };
    } as any);

    vi.mocked(ts.createProgram).mockReturnValue(makeProgram());

    const program = makeProgram([sf]);

    const result = await callTransformer(program);
    const text = result.getGlobalDiagnostics().map((item) => (
      typeof item.messageText === 'string' ? item.messageText : ''
    )).join('\n');
    // The failure carries the analysis error: the transformer reports it as a diagnostic with its stable code.
    expect(text).toContain('[NeoSyringe] NEO_MISSING_PROVIDER: Missing dep');
  });
});
