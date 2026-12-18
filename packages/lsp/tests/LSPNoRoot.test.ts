import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import init from '../src/index';

// Issue #319. The analysis of a project needs its root. A project that gives none (an empty `getCurrentDirectory()`) is
// not analysed under the process directory: the plugin returns the diagnostics TypeScript already had.

const neosyringeSource = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../neosyringe/src/index.ts');
const scratch: string[] = [];

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const DUPLICATE = `import { defineBuilderConfig } from '@djodjonx/neosyringe';
class Dup {}
export const config = defineBuilderConfig({ injections: [{ token: Dup }, { token: Dup }] });
`;

function service(): { file: string; root: string; service: ts.LanguageService } {
  const root = mkdtempSync(path.join(tmpdir(), 'neosyringe-lsp-noroot-'));
  scratch.push(root);
  mkdirSync(root, { recursive: true });
  const file = path.join(root, 'container.ts').replace(/\\/g, '/');
  writeFileSync(file, DUPLICATE);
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
      const content = ts.sys.readFile(name);
      return content === undefined ? undefined : ts.ScriptSnapshot.fromString(content);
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

describe('LSP without a project root', () => {
  it('an empty project directory returns the prior diagnostics', () => {
    const plugin = init({ typescript: ts });
    const { file, root, service: languageService } = service();
    const prior = languageService.getSemanticDiagnostics(file);

    const withRoot = plugin.create({ languageService, project: { getCurrentDirectory: () => root } });
    expect(neoMessages(withRoot.getSemanticDiagnostics(file))).toHaveLength(1);

    for (const directory of ['', undefined]) {
      const proxy = plugin.create({
        languageService,
        project: { getCurrentDirectory: () => directory as string },
      });
      const returned = proxy.getSemanticDiagnostics(file);
      expect(neoMessages(returned)).toEqual([]);
      expect(returned).toEqual(prior);
    }
  });
});
