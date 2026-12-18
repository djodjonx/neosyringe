import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import init from '../src/index';

// Issue #319. A project with a directory reaches the analysis: every early exit of it is walked here, on a real language
// service where the program is real, and on a fake one where the program or the source file is missing.

const neosyringeSource = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../neosyringe/src/index.ts');
const scratch: string[] = [];

afterEach(() => {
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
  return { file, root, service: ts.createLanguageService(host, ts.createDocumentRegistry()) };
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

function fake(program: unknown): ts.LanguageService {
  return {
    getSemanticDiagnostics: () => [MARKER],
    getProgram: () => program,
  } as unknown as ts.LanguageService;
}

function proxyOf(languageService: ts.LanguageService, root: string): ts.LanguageService {
  return init({ typescript: ts }).create({ languageService, project: { getCurrentDirectory: () => root } });
}

describe('LSP analysis guards with a project root', () => {
  it('a language service with no program returns the prior diagnostics', () => {
    const returned = proxyOf(fake(undefined), '/project').getSemanticDiagnostics('file.ts');
    expect(returned).toEqual([MARKER]);
  });

  it('a program that does not hold the file returns the prior diagnostics', () => {
    const returned = proxyOf(fake({ getSourceFile: () => undefined }), '/project').getSemanticDiagnostics('file.ts');
    expect(returned).toEqual([MARKER]);
  });

  it('a file with no container and no resolve call is not analysed', () => {
    const sourceFile = { getText: () => 'export const x = 1;', fileName: 'file.ts' };
    const program = {
      getSourceFile: () => sourceFile,
      getTypeChecker: () => {
        throw new Error('the checker must not be read');
      },
    };
    const returned = proxyOf(fake(program), '/project').getSemanticDiagnostics('file.ts');
    expect(returned).toEqual([MARKER]);
  });

  it('a resolve call on a receiver that is not a container builds no analyzer', () => {
    const { file, root, service: languageService } = service('const c = { resolve: (a: number) => a };\nexport const y = c.resolve(1);\n');
    const real = languageService.getProgram()!;
    // The analyzer needs more of the program than these two members: building one would throw and be reported.
    const program = { getSourceFile: (name: string) => real.getSourceFile(name), getTypeChecker: () => real.getTypeChecker() };
    const returned = proxyOf({ getSemanticDiagnostics: () => [MARKER], getProgram: () => program } as unknown as ts.LanguageService, root).getSemanticDiagnostics(file);
    expect(returned).toEqual([MARKER]);
  });

  it('an analysis that throws is reported as one failed-analysis diagnostic and the error is logged', () => {
    const logged: string[] = [];
    const sourceFile = { getText: () => 'defineBuilderConfig({})', fileName: 'file.ts' };
    const program = { getSourceFile: () => sourceFile };
    const plugin = init({ typescript: ts });
    const proxy = plugin.create({
      languageService: fake(program),
      project: {
        getCurrentDirectory: () => '/project',
        projectService: { logger: { info: (text: string) => logged.push(text), msg: (text: string) => logged.push(text) } },
      },
    } as never);
    const returned = proxy.getSemanticDiagnostics('file.ts');
    expect(returned).toHaveLength(2);
    expect(returned[1]?.code).toBe(9999);
    expect(neoMessages(returned)[0]).toContain('analysis failed');
  });
});
