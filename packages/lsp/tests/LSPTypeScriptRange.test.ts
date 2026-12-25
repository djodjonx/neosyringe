import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import * as ts from 'typescript';
import { TSContext } from '@djodjonx/neosyringe-core/context';
import init from '../src/index';

const MESSAGE = 'NEO_TYPESCRIPT_UNSUPPORTED: NeoSyringe supports typescript ~5.9.3 || ~6.0.3 || ~7.1.2; found 7.0.2. Install a supported version: npm install -D "typescript@~5.9.3 || ~6.0.3 || ~7.1.2".';
const scratch: string[] = [];
const services: ts.LanguageService[] = [];

afterEach(() => {
  for (const service of services.splice(0)) service.dispose();
  TSContext.reset();
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function textOf(diagnostic: ts.Diagnostic): string {
  return typeof diagnostic.messageText === 'string' ? diagnostic.messageText : diagnostic.messageText.messageText;
}

describe('editor typescript range', () => {
  it('an unsupported editor TypeScript adds one 9994 on the container file and nothing on another', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'neo-lsp-ts-range-'));
    scratch.push(root);
    const container = path.join(root, 'container.ts');
    const plain = path.join(root, 'plain.ts');
    mkdirSync(root, { recursive: true });
    writeFileSync(container, "const bad: number = 'no';\nexport const container = defineBuilderConfig({ injections: [] });\n");
    writeFileSync(plain, 'export const ready = 1;\n');
    const names = [container, plain];
    const options: ts.CompilerOptions = { strict: true, noLib: true, types: [], noEmit: true };
    const host: ts.LanguageServiceHost = {
      getScriptFileNames: () => names,
      getScriptVersion: () => '1',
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
    const service = ts.createLanguageService(host, ts.createDocumentRegistry());
    services.push(service);
    const editorTs = { ...ts, version: '7.0.2' } as typeof ts;
    const proxy = init({ typescript: editorTs }).create({ languageService: service });
    const prior = service.getSemanticDiagnostics(container);
    const onContainer = proxy.getSemanticDiagnostics(container);
    const added = onContainer.filter((diagnostic) => diagnostic.code === 9994);
    const onPlain = proxy.getSemanticDiagnostics(plain);
    const barePlain = service.getSemanticDiagnostics(plain);

    expect(prior.length).toBeGreaterThan(0);
    expect(onContainer.slice(0, prior.length).map((diagnostic) => diagnostic.code)).toEqual(prior.map((diagnostic) => diagnostic.code));
    expect(added).toHaveLength(1);
    expect(added[0]?.category).toBe(ts.DiagnosticCategory.Error);
    expect(added[0]?.start).toBe(0);
    expect(added[0]?.length).toBe(0);
    expect(textOf(added[0] ?? { messageText: '' })).toBe(MESSAGE);
    expect(onPlain.map((diagnostic) => diagnostic.code)).toEqual(barePlain.map((diagnostic) => diagnostic.code));
    expect(onPlain.filter((diagnostic) => diagnostic.code === 9994)).toEqual([]);
  });

  it('an unsupported editor TypeScript keeps every other language-service method', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'neo-lsp-ts-range-forward-'));
    scratch.push(root);
    const container = path.join(root, 'container.ts');
    const source = "const bad: number = 'no';\nexport const container = defineBuilderConfig({ injections: [] });\n";
    mkdirSync(root, { recursive: true });
    writeFileSync(container, source);
    const names = [container];
    const options: ts.CompilerOptions = { strict: true, noLib: true, types: [], noEmit: true };
    const host: ts.LanguageServiceHost = {
      getScriptFileNames: () => names,
      getScriptVersion: () => '1',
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
    const service = ts.createLanguageService(host, ts.createDocumentRegistry());
    services.push(service);
    const editorTs = { ...ts, version: '7.0.2' } as typeof ts;
    const proxy = init({ typescript: editorTs }).create({ languageService: service });
    const position = source.indexOf('container');
    const quickInfo = proxy.getQuickInfoAtPosition(container, position);
    const bareQuickInfo = service.getQuickInfoAtPosition(container, position);
    const syntax = proxy.getSyntacticDiagnostics(container);
    const bareSyntax = service.getSyntacticDiagnostics(container);

    expect(quickInfo).toBeDefined();
    expect(quickInfo).toEqual(bareQuickInfo);
    expect(syntax).toEqual(bareSyntax);
  });

  it('tsserver on 7.1 names the guide', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'neo-lsp-ts71-'));
    scratch.push(root);
    const container = path.join(root, 'container.ts');
    mkdirSync(root, { recursive: true });
    writeFileSync(container, 'export const container = defineBuilderConfig({ injections: [] });\n');
    const options: ts.CompilerOptions = { strict: true, noLib: true, types: [], noEmit: true };
    const host: ts.LanguageServiceHost = {
      getScriptFileNames: () => [container],
      getScriptVersion: () => '1',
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
    const service = ts.createLanguageService(host, ts.createDocumentRegistry());
    services.push(service);
    for (const version of ['7.1.2', '7.1.3']) {
      const editorTs = { ...ts, version } as typeof ts;
      const proxy = init({ typescript: editorTs }).create({ languageService: service });
      const added = proxy.getSemanticDiagnostics(container).filter((diagnostic) => diagnostic.code === 9994);
      expect(added, version).toHaveLength(1);
      expect(textOf(added[0] ?? { messageText: '' }), version).toBe(
        `NEO_TYPESCRIPT_UNSUPPORTED: typescript ${version} runs through the NeoSyringe VS Code extension only: install "NeoSyringe" (djodjonx.neosyringe-vscode): https://djodjonx.github.io/neosyringe/tools/graph#vs-code-extension`,
      );
    }
  });

  it('refuses 7.1.0-beta', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'neo-lsp-ts71-beta-'));
    scratch.push(root);
    const container = path.join(root, 'container.ts');
    writeFileSync(container, 'export const container = defineBuilderConfig({ injections: [] });\n');
    const options: ts.CompilerOptions = { strict: true, noLib: true, types: [], noEmit: true };
    const host: ts.LanguageServiceHost = {
      getScriptFileNames: () => [container],
      getScriptVersion: () => '1',
      getScriptSnapshot: (name) => {
        const content = ts.sys.readFile(name);
        return content === undefined ? undefined : ts.ScriptSnapshot.fromString(content);
      },
      getCurrentDirectory: () => root,
      getCompilationSettings: () => options,
      getDefaultLibFileName: () => 'lib.d.ts',
      fileExists: (name) => ts.sys.fileExists(name),
      readFile: (name) => ts.sys.readFile(name),
    };
    const service = ts.createLanguageService(host, ts.createDocumentRegistry());
    services.push(service);
    const editorTs = { ...ts, version: '7.1.0-beta' } as typeof ts;
    const proxy = init({ typescript: editorTs }).create({ languageService: service });
    const added = proxy.getSemanticDiagnostics(container).filter((diagnostic) => diagnostic.code === 9994);

    expect(added).toHaveLength(1);
    expect(textOf(added[0] ?? { messageText: '' })).toBe(MESSAGE.replace('found 7.0.2', 'found 7.1.0-beta'));
  });

  it('definePartialConfig file gets exactly one 9994', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'neo-lsp-ts-range-partial-'));
    scratch.push(root);
    const partial = path.join(root, 'partial.ts');
    mkdirSync(root, { recursive: true });
    writeFileSync(partial, 'export const part = definePartialConfig({ injections: [] });\n');
    const options: ts.CompilerOptions = { strict: true, noLib: true, types: [], noEmit: true };
    const host: ts.LanguageServiceHost = {
      getScriptFileNames: () => [partial],
      getScriptVersion: () => '1',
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
    const service = ts.createLanguageService(host, ts.createDocumentRegistry());
    services.push(service);
    const editorTs = { ...ts, version: '7.0.2' } as typeof ts;
    const proxy = init({ typescript: editorTs }).create({ languageService: service });
    const added = proxy.getSemanticDiagnostics(partial).filter((diagnostic) => diagnostic.code === 9994);

    expect(added).toHaveLength(1);
    expect(textOf(added[0] ?? { messageText: '' })).toBe(MESSAGE);
  });

  it('log once over two create calls', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'neo-lsp-ts-range-log-'));
    scratch.push(root);
    const container = path.join(root, 'container.ts');
    mkdirSync(root, { recursive: true });
    writeFileSync(container, 'export const container = defineBuilderConfig({ injections: [] });\n');
    const options: ts.CompilerOptions = { strict: true, noLib: true, types: [], noEmit: true };
    const host: ts.LanguageServiceHost = {
      getScriptFileNames: () => [container],
      getScriptVersion: () => '1',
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
    const service = ts.createLanguageService(host, ts.createDocumentRegistry());
    services.push(service);
    const logged: string[] = [];
    const logger = { info(message: string) { logged.push(message); } } as ts.server.Logger;
    const editorTs = { ...ts, version: '7.0.2' } as typeof ts;
    const plugin = init({ typescript: editorTs });
    const project = { projectService: { logger } };
    plugin.create({ languageService: service, project });
    plugin.create({ languageService: service, project });

    expect(logged).toEqual([`[NeoSyringe ERROR] ${MESSAGE}`]);
  });
});
