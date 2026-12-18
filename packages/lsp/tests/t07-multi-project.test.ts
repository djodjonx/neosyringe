import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import { TSContext } from '@djodjonx/neosyringe-core/context';
import init from '../src/index';

// Topic 07, test 6: one plugin module, two TypeScript projects, as tsserver loads them. Each project's diagnostics are its
// own, editing one does not stale the other, and the project root the analysis sees is the one of the project that asked.
// The language services are real (a host over a folder on disk); nothing of the plugin is mocked.

const neosyringeSource = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../neosyringe/src/index.ts');
const scratch: string[] = [];

afterEach(() => {
  TSContext.reset();
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const DUPLICATE = `import { defineBuilderConfig } from '@djodjonx/neosyringe';
class Dup {}
export const config = defineBuilderConfig({ injections: [{ token: Dup }, { token: Dup }] });
`;
const FIXED = `import { defineBuilderConfig } from '@djodjonx/neosyringe';
class Dup {}
export const config = defineBuilderConfig({ injections: [{ token: Dup }] });
`;
const MISSING = `import { defineBuilderConfig } from '@djodjonx/neosyringe';
interface Port { n: number }
class NeedsPort { constructor(readonly port: Port) {} }
export const config = defineBuilderConfig({ injections: [{ token: NeedsPort }] });
`;

interface Project {
  root: string;
  file: string;
  service: ts.LanguageService;
  edit(text: string): void;
}

/** A project folder with one container file and a real language service over it. */
function project(label: string, text: string): Project {
  const root = mkdtempSync(path.join(tmpdir(), `neosyringe-lsp-${label}-`));
  scratch.push(root);
  const file = path.join(root, 'container.ts').replace(/\\/g, '/');
  mkdirSync(root, { recursive: true });
  writeFileSync(file, text);
  const versions = new Map<string, number>();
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
    getScriptVersion: (name) => String(versions.get(name) ?? 0),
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
  return {
    root,
    file,
    service,
    edit(next) {
      writeFileSync(file, next);
      versions.set(file, (versions.get(file) ?? 0) + 1);
    },
  };
}

function messages(diagnostics: readonly ts.Diagnostic[]): string[] {
  return diagnostics
    .filter((diagnostic) => String(diagnostic.messageText).includes('[NeoSyringe]') || (typeof diagnostic.messageText !== 'string' && diagnostic.messageText.messageText.includes('[NeoSyringe]')))
    .map((diagnostic) => (typeof diagnostic.messageText === 'string' ? diagnostic.messageText : diagnostic.messageText.messageText));
}

describe('T07 test 6: one LSP plugin module, two TypeScript projects', () => {
  it('T07-6 two projects, one plugin module: each project reports its own diagnostics', () => {
    const plugin = init({ typescript: ts });
    const a = project('a', DUPLICATE);
    const b = project('b', MISSING);
    const proxyA = plugin.create({ languageService: a.service, project: { getCurrentDirectory: () => a.root } });
    const proxyB = plugin.create({ languageService: b.service, project: { getCurrentDirectory: () => b.root } });

    const ofA = messages(proxyA.getSemanticDiagnostics(a.file));
    const ofB = messages(proxyB.getSemanticDiagnostics(b.file));
    expect(ofA.length).toBe(1);
    expect(ofA[0]).toContain('Dup');
    expect(ofB.length).toBe(1);
    expect(ofB[0]).toContain('Port');
    // Asked again in the other order: no diagnostic moves from one project to the other.
    expect(messages(proxyB.getSemanticDiagnostics(b.file))).toEqual(ofB);
    expect(messages(proxyA.getSemanticDiagnostics(a.file))).toEqual(ofA);
  });

  it('T07-6 editing project A does not stale project B', () => {
    const plugin = init({ typescript: ts });
    const a = project('a', DUPLICATE);
    const b = project('b', MISSING);
    const proxyA = plugin.create({ languageService: a.service, project: { getCurrentDirectory: () => a.root } });
    const proxyB = plugin.create({ languageService: b.service, project: { getCurrentDirectory: () => b.root } });
    const before = messages(proxyB.getSemanticDiagnostics(b.file));
    expect(messages(proxyA.getSemanticDiagnostics(a.file)).length).toBe(1);

    a.edit(FIXED);
    expect(messages(proxyA.getSemanticDiagnostics(a.file))).toEqual([]);
    expect(messages(proxyB.getSemanticDiagnostics(b.file))).toEqual(before);

    b.edit(MISSING.replace('class NeedsPort', 'class NeedsPortToo').replace('token: NeedsPort', 'token: NeedsPortToo'));
    const after = messages(proxyB.getSemanticDiagnostics(b.file));
    expect(after.length).toBe(1);
    expect(after[0]).toContain('NeedsPortToo');
    a.edit(DUPLICATE);
    expect(messages(proxyA.getSemanticDiagnostics(a.file)).length).toBe(1);
    expect(messages(proxyB.getSemanticDiagnostics(b.file))).toEqual(after);
  });

  it("T07-6 a project created first keeps its own analysis after another one is created", () => {
    const plugin = init({ typescript: ts });
    const a = project('a', DUPLICATE);
    const b = project('b', MISSING);
    const proxyA = plugin.create({ languageService: a.service, project: { getCurrentDirectory: () => a.root } });
    plugin.create({ languageService: b.service, project: { getCurrentDirectory: () => b.root } });
    // Project B was created last. A asks now: its diagnostics are A's, not B's.
    const ofA = messages(proxyA.getSemanticDiagnostics(a.file));
    expect(ofA.length).toBe(1);
    expect(ofA[0]).toContain('Dup');
  });

  it('T07-6 without a project directory the file is not analysed', () => {
    const plugin = init({ typescript: ts });
    const a = project('a', DUPLICATE);
    const proxy = plugin.create({ languageService: a.service });
    expect(messages(proxy.getSemanticDiagnostics(a.file))).toEqual([]);
    expect(readFileSync(a.file, 'utf8')).toBe(DUPLICATE);
  });
});
