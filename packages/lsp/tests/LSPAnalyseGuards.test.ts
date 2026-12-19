import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';
import init from '../src/index';

// Issue #319. A project with a directory reaches the analysis: every early exit of it is walked here, on a real language
// service and a real program. A language service that has no program, or a program that lacks the file, is the real one
// with `getProgram` answering that.

const neosyringeSource = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../neosyringe/src/index.ts');
const scratch: string[] = [];
const opened: ts.LanguageService[] = [];

afterEach(() => {
  for (const languageService of opened.splice(0)) languageService.dispose();
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function service(content: string): { file: string; root: string; service: ts.LanguageService } {
  const root = mkdtempSync(path.join(tmpdir(), 'neosyringe-lsp-guards-'));
  scratch.push(root);
  mkdirSync(root, { recursive: true });
  const file = path.join(root, 'file.ts').replace(/\\/g, '/');
  writeFileSync(file, content);
  const options: ts.CompilerOptions = {
    strict: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    noLib: true,
    types: [],
    skipLibCheck: true,
    baseUrl: root,
    paths: { '@djodjonx/neosyringe': [neosyringeSource] },
  };
  const host: ts.LanguageServiceHost = {
    getScriptFileNames: () => [file],
    getScriptVersion: () => '0',
    getScriptSnapshot: (name) => {
      const text = ts.sys.readFile(name);
      return text === undefined ? undefined : ts.ScriptSnapshot.fromString(text);
    },
    getCurrentDirectory: () => root,
    getCompilationSettings: () => options,
    getDefaultLibFileName: () => 'lib.d.ts',
    fileExists: (name) => ts.sys.fileExists(name),
    readFile: (name) => ts.sys.readFile(name),
    readDirectory: (dir, extensions, exclude, include, depth) => ts.sys.readDirectory(dir, extensions, exclude, include, depth),
    directoryExists: (dir) => ts.sys.directoryExists(dir),
  };
  const languageService = ts.createLanguageService(host, ts.createDocumentRegistry());
  opened.push(languageService);
  return { file, root, service: languageService };
}

function neoMessages(diagnostics: readonly ts.Diagnostic[]): string[] {
  return diagnostics
    .map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'))
    .filter((text) => text.includes('[NeoSyringe]'));
}

const MARKER: ts.Diagnostic = {
  file: undefined,
  start: undefined,
  length: undefined,
  messageText: 'prior',
  category: ts.DiagnosticCategory.Error,
  code: 1,
};

/** The real language service, answering `MARKER` for the diagnostics and `program` for the program. A spread of a real service, no cast. */
function withProgram(real: ts.LanguageService, program: ts.Program | undefined): ts.LanguageService {
  return { ...real, getSemanticDiagnostics: () => [MARKER], getProgram: () => program };
}

function proxyOf(languageService: ts.LanguageService, root: string): ts.LanguageService {
  return init({ typescript: ts }).create({ languageService, project: { getCurrentDirectory: () => root } });
}

describe('LSP analysis guards with a project root', () => {
  it('a language service with no program returns the prior diagnostics', () => {
    const { file, root, service: real } = service('export const x = 1;\n');
    const returned = proxyOf(withProgram(real, undefined), root).getSemanticDiagnostics(file);
    expect(returned).toEqual([MARKER]);
  });

  it('a program that does not hold the file returns the prior diagnostics', () => {
    const { root, service: real } = service("import { defineBuilderConfig } from '@djodjonx/neosyringe';\nexport const c = defineBuilderConfig({ injections: [] });\n");
    const program = real.getProgram()!;
    const absent = path.join(root, 'absent.ts').replace(/\\/g, '/');
    const getTypeChecker = vi.spyOn(program, 'getTypeChecker');
    expect(program.getSourceFile(absent)).toBeUndefined();
    const returned = proxyOf(withProgram(real, program), root).getSemanticDiagnostics(absent);
    expect(returned).toEqual([MARKER]);
    expect(getTypeChecker).not.toHaveBeenCalled();
  });

  it('a file with no container and no resolve call is not analysed', () => {
    const { file, root, service: real } = service('export const x = 1;\n');
    const program = real.getProgram()!;
    const getTypeChecker = vi.spyOn(program, 'getTypeChecker').mockImplementation(() => {
      throw new Error('the checker must not be read');
    });
    const returned = proxyOf(withProgram(real, program), root).getSemanticDiagnostics(file);
    expect(returned).toEqual([MARKER]);
    expect(getTypeChecker).not.toHaveBeenCalled();
  });

  it('a resolve call on a receiver that is not a container builds no analyzer', () => {
    const { file, root, service: real } = service('const c = { resolve: (a: number) => a };\nexport const y = c.resolve(1);\n');
    const program = real.getProgram()!;
    // The analyzer reads the files of the program to build its project: a program asked for them was analysed.
    const getSourceFiles = vi.spyOn(program, 'getSourceFiles');
    const returned = proxyOf(withProgram(real, program), root).getSemanticDiagnostics(file);
    expect(returned).toEqual([MARKER]);
    expect(getSourceFiles).not.toHaveBeenCalled();
  });

  it('an analysis that throws is reported as one failed-analysis diagnostic and the error is logged', () => {
    const logged: string[] = [];
    const { file, root, service: real } = service("import { defineBuilderConfig } from '@djodjonx/neosyringe';\nexport const c = defineBuilderConfig({ injections: [] });\n");
    const program = real.getProgram()!;
    vi.spyOn(program, 'getTypeChecker').mockImplementation(() => {
      throw new Error('checker unavailable');
    });
    const proxy = init({ typescript: ts }).create({
      languageService: withProgram(real, program),
      project: {
        getCurrentDirectory: () => root,
        projectService: { logger: { info: (text: string) => logged.push(text), msg: (text: string) => logged.push(text) } },
      },
    } as never);
    const returned = proxy.getSemanticDiagnostics(file);
    expect(returned).toHaveLength(2);
    expect(returned[1]?.code).toBe(9999);
    expect(neoMessages(returned)[0]).toContain('analysis failed');
    expect(neoMessages(returned)[0]).toContain('checker unavailable');
    expect(logged.some((text) => text.includes('NeoSyringe analysis failed: checker unavailable'))).toBe(true);
  });
});
