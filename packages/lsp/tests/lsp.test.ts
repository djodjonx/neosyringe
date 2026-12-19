import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TSContext } from '@djodjonx/neosyringe-core/context';
import init from '../src/index';

// The plugin runs on a real language service over files on disk: the real program, checker and analyzer.

const neosyringeSource = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../neosyringe/src/index.ts');
const scratch: string[] = [];
const opened: ts.LanguageService[] = [];

afterEach(() => {
  for (const languageService of opened.splice(0)) languageService.dispose();
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const IMPORT = "import { defineBuilderConfig } from '@djodjonx/neosyringe';\n";
const FAULTY = `${IMPORT}export class Missing {}\nexport class Service { constructor(public dep: Missing) {} }\nexport const container = defineBuilderConfig({ injections: [{ token: Service }] });\n`;
const SOUND = `${IMPORT}export class Service {}\nexport const container = defineBuilderConfig({ injections: [{ token: Service }] });\n`;

function service(content: string): { file: string; root: string; service: ts.LanguageService } {
  const root = mkdtempSync(path.join(tmpdir(), 'neosyringe-lsp-'));
  scratch.push(root);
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

function proxyOf(languageService: ts.LanguageService, root: string): ts.LanguageService {
  return init({ typescript: ts }).create({ languageService, project: { getCurrentDirectory: () => root } });
}

function neoMessages(diagnostics: readonly ts.Diagnostic[]): string[] {
  return diagnostics
    .map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'))
    .filter((text) => text.includes('[NeoSyringe]'));
}

describe('LSP Plugin', () => {
  it('should create a proxy language service', () => {
    const { root, service: real } = service('export const x = 1;\n');
    const proxy = proxyOf(real, root);
    expect(proxy).toBeDefined();
    expect(proxy.getSemanticDiagnostics).toBeDefined();
  });

  it('should pass through diagnostics if no program', () => {
    const { file, root, service: real } = service('export const x = 1;\n');
    const getSemanticDiagnostics = vi.fn(() => []);
    const proxy = proxyOf({ ...real, getSemanticDiagnostics, getProgram: () => undefined }, root);

    expect(proxy.getSemanticDiagnostics(file)).toEqual([]);
    expect(getSemanticDiagnostics).toHaveBeenCalledWith(file);
  });

  it('should analyze file if it contains defineBuilderConfig', () => {
    const faulty = service(FAULTY);
    const sound = service(SOUND);

    const faultyMessages = neoMessages(proxyOf(faulty.service, faulty.root).getSemanticDiagnostics(faulty.file));
    const soundMessages = neoMessages(proxyOf(sound.service, sound.root).getSemanticDiagnostics(sound.file));

    // A faulty container (a dependency nobody registers) is reported; a sound one is not.
    expect(faultyMessages.length).toBeGreaterThan(0);
    expect(faultyMessages[0]).toMatch(/\[NeoSyringe\] NEO_[A-Z_]+: /);
    expect(soundMessages).toEqual([]);
  });

  it('should skip analysis if defineBuilderConfig is missing', () => {
    const { file, root, service: real } = service('export const x = 1;\n');
    const getSemanticDiagnostics = vi.spyOn(real, 'getSemanticDiagnostics');

    const diagnostics = proxyOf(real, root).getSemanticDiagnostics(file);

    // Should exit early
    expect(getSemanticDiagnostics).toHaveBeenCalled();
    expect(neoMessages(diagnostics)).toEqual([]);
  });

  it('create leaves a sentinel TSContext.ts', () => {
    const sentinel = { ...ts } as typeof ts;
    TSContext.ts = sentinel;
    try {
      const { file, root, service: real } = service(FAULTY);
      const proxy = proxyOf(real, root);
      const messages = neoMessages(proxy.getSemanticDiagnostics(file));
      // The diagnostics are still produced, and the process-wide compiler is not the one of the language service.
      expect(messages.length).toBeGreaterThan(0);
      expect(TSContext.ts).toBe(sentinel);
    } finally {
      TSContext.reset();
    }
  });
});
