import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, it, expect, vi } from 'vitest';
import { TSContext } from '@djodjonx/neosyringe-core/context';
import init from '../src/index';
import * as ts from 'typescript';
import * as path from 'path';

describe('LSP Diagnostics Integration', () => {
  const modules = { typescript: ts };
  const pluginFactory = init(modules);

  const createMockLogger = () => ({
    info: () => {},
    loggingEnabled: () => false,
    startGroup: () => {},
    endGroup: () => {},
  });

  const createPluginProxy = (languageService: any) => {
    return pluginFactory.create({
      languageService,
      project: { getCurrentDirectory: () => process.cwd(), projectService: { logger: createMockLogger() } }
    } as any);
  };

  it('should report circular dependency diagnostics', () => {
    const fileName = path.resolve('/tmp/cycle-test.ts').replace(/\\/g, '/');
    const fileContent = `
      import { defineBuilderConfig } from '@djodjonx/neosyringe';
      class A { constructor(b: B) {} }
      class B { constructor(a: A) {} }
      export const container = defineBuilderConfig({
        injections: [
          { token: A },
          { token: B }
        ]
      });
    `;

    const program = ts.createProgram({
        rootNames: [fileName],
        options: { },
        host: {
            ...ts.createCompilerHost({}),
            getSourceFile: (name) => name === fileName ? ts.createSourceFile(fileName, fileContent, ts.ScriptTarget.Latest) : undefined,
            writeFile: () => {},
            getDefaultLibFileName: () => 'lib.d.ts',
            getCurrentDirectory: () => '/',
            getCanonicalFileName: (f) => f,
            useCaseSensitiveFileNames: () => true,
            getNewLine: () => '\n',
            fileExists: (f) => f === fileName,
            readFile: (f) => f === fileName ? fileContent : undefined,
        }
    });

    const languageServiceMock = {
      getSemanticDiagnostics: () => [],
      getProgram: () => program,
    };

    const proxy = createPluginProxy(languageServiceMock);

    const diagnostics = proxy.getSemanticDiagnostics(fileName);

    expect(diagnostics.length).toBeGreaterThan(0);
    expect(diagnostics[0].messageText).toContain('[NeoSyringe] NEO_CYCLE: Circular dependency detected');
  });

  it('should report missing binding diagnostics', () => {
    const fileName = path.resolve('/tmp/missing-test.ts').replace(/\\/g, '/');
    const fileContent = `
      import { defineBuilderConfig } from '@djodjonx/neosyringe';
      interface B {}
      class A { constructor(b: B) {} }
      export const container = defineBuilderConfig({
        injections: [
          { token: A }
        ]
      });
    `;

    const program = ts.createProgram({
        rootNames: [fileName],
        options: { },
        host: {
            ...ts.createCompilerHost({}),
            getSourceFile: (name) => name === fileName ? ts.createSourceFile(fileName, fileContent, ts.ScriptTarget.Latest) : undefined,
            writeFile: () => {},
            getDefaultLibFileName: () => 'lib.d.ts',
            getCurrentDirectory: () => '/',
            getCanonicalFileName: (f) => f,
            useCaseSensitiveFileNames: () => true,
            getNewLine: () => '\n',
            fileExists: (f) => f === fileName,
            readFile: (f) => f === fileName ? fileContent : undefined,
        }
    });

    const languageServiceMock = {
      getSemanticDiagnostics: () => [],
      getProgram: () => program,
    };

    const proxy = createPluginProxy(languageServiceMock);
    const diagnostics = proxy.getSemanticDiagnostics(fileName);

    expect(diagnostics.length).toBeGreaterThan(0);
    expect(diagnostics[0].messageText).toContain('[NeoSyringe] NEO_MISSING_PROVIDER: Missing injection');
  });

  it('should not report error when dependency is in legacy container', () => {
    const fileName = path.resolve('/tmp/legacy-valid.ts').replace(/\\/g, '/');
    const fileContent = `
      import { defineBuilderConfig, declareContainerTokens } from '@djodjonx/neosyringe';

      class AuthService {}
      class UserService { constructor(auth: AuthService) {} }

      const legacy = declareContainerTokens<{
        AuthService: AuthService;
      }>({});

      export const container = defineBuilderConfig({
        useContainer: legacy,
        injections: [
          { token: UserService }
        ]
      });
    `;

    const program = ts.createProgram({
        rootNames: [fileName],
        options: { },
        host: {
            ...ts.createCompilerHost({}),
            getSourceFile: (name) => name === fileName ? ts.createSourceFile(fileName, fileContent, ts.ScriptTarget.Latest) : undefined,
            writeFile: () => {},
            getDefaultLibFileName: () => 'lib.d.ts',
            getCurrentDirectory: () => '/',
            getCanonicalFileName: (f) => f,
            useCaseSensitiveFileNames: () => true,
            getNewLine: () => '\n',
            fileExists: (f) => f === fileName,
            readFile: (f) => f === fileName ? fileContent : undefined,
        }
    });

    const languageServiceMock = {
      getSemanticDiagnostics: () => [],
      getProgram: () => program,
    };

    const proxy = createPluginProxy(languageServiceMock);
    const diagnostics = proxy.getSemanticDiagnostics(fileName);

    // Should have NO errors - AuthService is in legacy container
    const neoSyringeErrors = diagnostics.filter((d: any) =>
      typeof d.messageText === 'string' && d.messageText.includes('[NeoSyringe]')
    );
    expect(neoSyringeErrors.length).toBe(0);
  });

  it('should report duplicate error when overriding legacy token', () => {
    const fileName = path.resolve('/tmp/legacy-duplicate.ts').replace(/\\/g, '/');
    const fileContent = `
      import { defineBuilderConfig, declareContainerTokens } from '@djodjonx/neosyringe';

      class AuthService {}
      class MyAuthService {}

      const legacy = declareContainerTokens<{
        AuthService: AuthService;
      }>({});

      export const container = defineBuilderConfig({
        useContainer: legacy,
        injections: [
          { token: AuthService, provider: MyAuthService }  // Duplicate!
        ]
      });
    `;

    const program = ts.createProgram({
        rootNames: [fileName],
        options: { },
        host: {
            ...ts.createCompilerHost({}),
            getSourceFile: (name) => name === fileName ? ts.createSourceFile(fileName, fileContent, ts.ScriptTarget.Latest) : undefined,
            writeFile: () => {},
            getDefaultLibFileName: () => 'lib.d.ts',
            getCurrentDirectory: () => '/',
            getCanonicalFileName: (f) => f,
            useCaseSensitiveFileNames: () => true,
            getNewLine: () => '\n',
            fileExists: (f) => f === fileName,
            readFile: (f) => f === fileName ? fileContent : undefined,
        }
    });

    const languageServiceMock = {
      getSemanticDiagnostics: () => [],
      getProgram: () => program,
    };

    const proxy = createPluginProxy(languageServiceMock);
    const diagnostics = proxy.getSemanticDiagnostics(fileName);

    expect(diagnostics.length).toBeGreaterThan(0);
    expect(diagnostics[0].messageText).toContain('[NeoSyringe]');
    expect(diagnostics[0].messageText).toContain('Duplicate');
  });

  it('should report duplicate error at exact position of duplicate registration', () => {
    const fileName = path.resolve('/tmp/duplicate-position.ts').replace(/\\/g, '/');
    const fileContent = `
      import { defineBuilderConfig } from '@djodjonx/neosyringe';

      // This is a comment that should NOT be highlighted
      class AuthService {}

      export const container = defineBuilderConfig({
        injections: [
          { token: AuthService },  // First registration
          { token: AuthService }   // Duplicate - should be highlighted HERE
        ]
      });
    `;

    const program = ts.createProgram({
        rootNames: [fileName],
        options: { },
        host: {
            ...ts.createCompilerHost({}),
            getSourceFile: (name) => name === fileName ? ts.createSourceFile(fileName, fileContent, ts.ScriptTarget.Latest) : undefined,
            writeFile: () => {},
            getDefaultLibFileName: () => 'lib.d.ts',
            getCurrentDirectory: () => '/',
            getCanonicalFileName: (f) => f,
            useCaseSensitiveFileNames: () => true,
            getNewLine: () => '\n',
            fileExists: (f) => f === fileName,
            readFile: (f) => f === fileName ? fileContent : undefined,
        }
    });

    const languageServiceMock = {
      getSemanticDiagnostics: () => [],
      getProgram: () => program,
    };

    const proxy = createPluginProxy(languageServiceMock);
    const diagnostics = proxy.getSemanticDiagnostics(fileName);

    expect(diagnostics.length).toBeGreaterThan(0);
    const dupeDiag = diagnostics.find((d: any) =>
      typeof d.messageText === 'string' && d.messageText.includes('Duplicate')
    );

    expect(dupeDiag).toBeDefined();
    expect(dupeDiag!.messageText).toContain('[NeoSyringe]');
    expect(dupeDiag!.messageText).toContain('Duplicate registration');

    // Verify the error is NOT at position 0 (which would be the comment)
    expect(dupeDiag!.start).toBeDefined();
    expect(dupeDiag!.start).toBeGreaterThan(0);

    // Verify the error is positioned at the second registration
    const sourceFile = program.getSourceFile(fileName)!;
    const start = dupeDiag!.start!;
    const length = dupeDiag!.length!;
    const highlightedText = sourceFile.text.substring(start, start + length);

    // The highlighted text should now contain just the token (improved precision)
    // Previously it contained the full object { token: AuthService }
    // Now it points directly to the AuthService token
    expect(highlightedText).toContain('AuthService');

    // Should NOT be highlighting the comment
    expect(highlightedText).not.toContain('This is a comment');
  });

  it('should report type mismatch error when provider does not satisfy token type', () => {
    const fileName = path.resolve('/tmp/type-mismatch.ts').replace(/\\/g, '/');
    const fileContent = `
      import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';

      interface ILogger {
        log(message: string): void;
      }

      interface IRepository {
        save(data: any): void;
      }

      class ConsoleLogger implements ILogger {
        log(message: string): void {
          console.log(message);
        }
      }

      export const container = defineBuilderConfig({
        injections: [
          { token: useInterface<ILogger>(), provider: ConsoleLogger },  // OK
          { token: useInterface<IRepository>(), provider: ConsoleLogger }  // Type mismatch!
        ]
      });
    `;

    const program = ts.createProgram({
        rootNames: [fileName],
        options: { },
        host: {
            ...ts.createCompilerHost({}),
            getSourceFile: (name) => name === fileName ? ts.createSourceFile(fileName, fileContent, ts.ScriptTarget.Latest) : undefined,
            writeFile: () => {},
            getDefaultLibFileName: () => 'lib.d.ts',
            getCurrentDirectory: () => '/',
            getCanonicalFileName: (f) => f,
            useCaseSensitiveFileNames: () => true,
            getNewLine: () => '\n',
            fileExists: (f) => f === fileName,
            readFile: (f) => f === fileName ? fileContent : undefined,
        }
    });

    const languageServiceMock = {
      getSemanticDiagnostics: () => [],
      getProgram: () => program,
    };

    const proxy = createPluginProxy(languageServiceMock);
    const diagnostics = proxy.getSemanticDiagnostics(fileName);

    expect(diagnostics.length).toBeGreaterThan(0);
    const typeMismatchDiag = diagnostics.find((d: any) =>
      typeof d.messageText === 'string' && d.messageText.includes('Type mismatch')
    );

    expect(typeMismatchDiag).toBeDefined();
    expect(typeMismatchDiag!.messageText).toContain('[NeoSyringe]');
    expect(typeMismatchDiag!.messageText).toContain('not assignable');

    // Verify the error is positioned at the second registration
    expect(typeMismatchDiag!.start).toBeDefined();
    expect(typeMismatchDiag!.start).toBeGreaterThan(0);

    const sourceFile = program.getSourceFile(fileName)!;
    const start = typeMismatchDiag!.start!;
    const length = typeMismatchDiag!.length!;
    const highlightedText = sourceFile.text.substring(start, start + length);

    // Should highlight the registration with type mismatch
    expect(highlightedText).toContain('IRepository');
    expect(highlightedText).toContain('ConsoleLogger');
  });

  it('catches errors thrown by extractForFile and logs them without propagating', () => {
    // Covers index.ts:98 — the catch block when analysis throws unexpectedly.
    // The program is a real one; its checker is the part that fails.
    const fileName = path.resolve('/tmp/catch-block-test.ts').replace(/\\/g, '/');
    const fileContent = 'function defineBuilderConfig(c) { return c; }\nexport const app = defineBuilderConfig({ injections: [] });';

    const loggedMessages: string[] = [];
    const loggingTsLogger = {
      info: (msg: string) => { loggedMessages.push(msg); },
      loggingEnabled: () => true,
      startGroup: () => {},
      endGroup: () => {},
    };

    const program = ts.createProgram({
      rootNames: [fileName],
      options: {},
      host: {
        ...ts.createCompilerHost({}),
        getSourceFile: (name) => name === fileName ? ts.createSourceFile(fileName, fileContent, ts.ScriptTarget.Latest, true) : undefined,
        writeFile: () => {},
        getDefaultLibFileName: () => 'lib.d.ts',
        getCurrentDirectory: () => '/',
        getCanonicalFileName: (f) => f,
        useCaseSensitiveFileNames: () => true,
        getNewLine: () => '\n',
        fileExists: (f) => f === fileName,
        readFile: (f) => f === fileName ? fileContent : undefined,
      },
    });
    expect(program.getSourceFile(fileName)).toBeDefined();
    vi.spyOn(program, 'getTypeChecker').mockImplementation(() => {
      throw new Error('checker unavailable');
    });
    const languageService = {
      getSemanticDiagnostics: () => [],
      getProgram: () => program,
    };

    const proxy = pluginFactory.create({
      languageService,
      project: { getCurrentDirectory: () => process.cwd(), projectService: { logger: loggingTsLogger } },
    } as any);

    expect(() => proxy.getSemanticDiagnostics(fileName)).not.toThrow();
    expect(loggedMessages.some(m => m.includes('NeoSyringe analysis failed: checker unavailable'))).toBe(true);
  });
});

const neosyringeSource = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../neosyringe/src/index.ts');
const scratch: string[] = [];
const services: ts.LanguageService[] = [];

const BARE = `import { defineBuilderConfig } from '@djodjonx/neosyringe';
export class Missing {}
export class Service { constructor(public dep: Missing) {} }
export function makeContainer() {
  return defineBuilderConfig({ injections: [{ token: Service }] });
}
`;

const ASSIGNED = `import { defineBuilderConfig } from '@djodjonx/neosyringe';
export class Missing {}
export class Service { constructor(public dep: Missing) {} }
export function makeContainer() {
  const container = defineBuilderConfig({ injections: [{ token: Service }] });
  return container;
}
`;

const OTHER = `import { defineBuilderConfig } from '@djodjonx/neosyringe';
export class Missing {}
export class Needs { constructor(public dep: Missing) {} }
export const container = defineBuilderConfig({ injections: [{ token: Needs }] });
`;

const UNKNOWN = `import { defineBuilderConfig } from '@djodjonx/neosyringe';
export class Db {}
export const container = defineBuilderConfig({
  injections: [{ token: Db, lifecyle: 'transient' }],
});
`;

afterEach(() => {
  for (const service of services.splice(0)) service.dispose();
  TSContext.reset();
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A real language service over one or two container files. */
function project(label: string, texts: Record<string, string>): { root: string; files: Record<string, string>; service: ts.LanguageService } {
  const root = mkdtempSync(path.join(tmpdir(), `neosyringe-lsp-f92-${label}-`));
  scratch.push(root);
  const files: Record<string, string> = {};
  for (const [name, text] of Object.entries(texts)) {
    const file = path.join(root, name).replace(/\\/g, '/');
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
    files[name] = file;
  }
  const names = Object.values(files);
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
  return { root, files, service };
}

function neo(diagnostics: readonly ts.Diagnostic[]): ts.Diagnostic[] {
  return diagnostics.filter((diagnostic) => {
    const text = typeof diagnostic.messageText === 'string' ? diagnostic.messageText : diagnostic.messageText.messageText;
    return text.includes('[NeoSyringe]');
  });
}

function textOf(diagnostic: ts.Diagnostic): string {
  return typeof diagnostic.messageText === 'string' ? diagnostic.messageText : diagnostic.messageText.messageText;
}

function builderCall(service: ts.LanguageService, file: string): ts.CallExpression {
  const sourceFile = service.getProgram()?.getSourceFile(file);
  if (sourceFile === undefined) throw new Error(`file missing: ${file}`);
  let found: ts.CallExpression | undefined;
  const visit = (node: ts.Node): void => {
    if (found !== undefined) return;
    if (ts.isCallExpression(node) && node.expression.getText(sourceFile) === 'defineBuilderConfig') found = node;
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  if (found === undefined) throw new Error('defineBuilderConfig call missing');
  return found;
}

describe('a bare return in the editor', () => {
  it('one diagnostic on the defineBuilderConfig call', () => {
    const opened = project('bare', { 'src/container.ts': BARE });
    const file = opened.files['src/container.ts'];
    if (file === undefined) throw new Error('file missing');
    const plugin = init({ typescript: ts }).create({
      languageService: opened.service,
      project: { getCurrentDirectory: () => opened.root },
    });
    const found = neo(plugin.getSemanticDiagnostics(file));
    expect(found).toHaveLength(1);
    const diagnostic = found[0];
    if (diagnostic === undefined) throw new Error('diagnostic missing');
    const call = builderCall(opened.service, file);
    const start = call.getStart(call.getSourceFile());
    expect(diagnostic.code).toBe(9994);
    expect(diagnostic.category).toBe(ts.DiagnosticCategory.Error);
    expect(textOf(diagnostic).startsWith('[NeoSyringe] NEO_CONFIG_UNSUPPORTED:')).toBe(true);
    expect(diagnostic.start).toBe(start);
    expect(diagnostic.length).toBe(call.getEnd() - start);
  });

  it('the assigned form reports only the missing provider', () => {
    const opened = project('assigned', { 'src/container.ts': ASSIGNED });
    const file = opened.files['src/container.ts'];
    if (file === undefined) throw new Error('file missing');
    const plugin = init({ typescript: ts }).create({
      languageService: opened.service,
      project: { getCurrentDirectory: () => opened.root },
    });
    const found = neo(plugin.getSemanticDiagnostics(file));
    expect(found).toHaveLength(1);
    expect(found.filter((diagnostic) => textOf(diagnostic).includes('NEO_MISSING_PROVIDER'))).toHaveLength(1);
  });

  it('a second file keeps its missing provider diagnostic', () => {
    const opened = project('two', { 'src/container.ts': BARE, 'src/other.ts': OTHER });
    const bare = opened.files['src/container.ts'];
    const other = opened.files['src/other.ts'];
    if (bare === undefined || other === undefined) throw new Error('file missing');
    const plugin = init({ typescript: ts }).create({
      languageService: opened.service,
      project: { getCurrentDirectory: () => opened.root },
    });
    const ofBare = neo(plugin.getSemanticDiagnostics(bare));
    const ofOther = neo(plugin.getSemanticDiagnostics(other));
    expect(ofBare.filter((diagnostic) => textOf(diagnostic).includes('NEO_CONFIG_UNSUPPORTED'))).toHaveLength(1);
    expect(ofOther.filter((diagnostic) => textOf(diagnostic).includes('NEO_MISSING_PROVIDER'))).toHaveLength(1);
    expect(ofOther.filter((diagnostic) => textOf(diagnostic).includes('NEO_CONFIG_UNSUPPORTED'))).toHaveLength(0);
  });
});

const CONTAINER = `import { defineBuilderConfig } from '@djodjonx/neosyringe';
export class Missing {}
export class Service { constructor(public dep: Missing) {} }
export const container = defineBuilderConfig({ injections: [{ token: Service }] });
`;

const OTHER_UNRESOLVED = `import { defineBuilderConfig } from '@djodjonx/neosyringe';
import { Repo } from './not-written-yet';
export const other = defineBuilderConfig({ injections: [{ token: Repo }] });
`;

const THIRD_UNRESOLVED = `import { defineBuilderConfig } from '@djodjonx/neosyringe';
import { Repo } from './missing-a';
export const third = defineBuilderConfig({ injections: [{ token: Repo }] });
`;

const OTHER_INTERFACE = `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
export class A {}
export const other = defineBuilderConfig({ injections: [{ token: useInterface(), provider: A }] });
`;

const USAGE = `import { useInterface } from '@djodjonx/neosyringe';
import { container } from './container';
container.resolve(useInterface());
`;

function editor(label: string, texts: Record<string, string>) {
  const opened = project(label, texts);
  const plugin = init({ typescript: ts }).create({
    languageService: opened.service,
    project: { getCurrentDirectory: () => opened.root },
  });
  return { opened, plugin };
}

function fileOf(opened: { files: Record<string, string> }, name: string): string {
  const file = opened.files[name];
  if (file === undefined) throw new Error(`file missing: ${name}`);
  return file;
}

describe('analysis failures in the editor', () => {
  it('keeps NEO_MISSING_PROVIDER of container.ts while other.ts imports an unresolved token', () => {
    const two = editor('two-unresolved', { 'src/container.ts': CONTAINER, 'src/other.ts': OTHER_UNRESOLVED });
    const container = fileOf(two.opened, 'src/container.ts');
    const ofContainer = neo(two.plugin.getSemanticDiagnostics(container));
    expect(ofContainer.filter((diagnostic) => textOf(diagnostic).includes('NEO_MISSING_PROVIDER'))).toHaveLength(1);

    const three = editor('three-unresolved', {
      'src/container.ts': CONTAINER,
      'src/other.ts': OTHER_UNRESOLVED,
      'src/third.ts': THIRD_UNRESOLVED,
    });
    const containerAgain = fileOf(three.opened, 'src/container.ts');
    const ofThree = neo(three.plugin.getSemanticDiagnostics(containerAgain));
    expect(ofThree.filter((diagnostic) => textOf(diagnostic).includes('NEO_MISSING_PROVIDER'))).toHaveLength(1);
  });

  it('keeps NEO_MISSING_PROVIDER when another builder fails to parse', () => {
    const opened = editor('failed-builder', { 'src/container.ts': CONTAINER, 'src/other.ts': OTHER_INTERFACE });
    const container = fileOf(opened.opened, 'src/container.ts');
    const other = fileOf(opened.opened, 'src/other.ts');
    const ofContainer = neo(opened.plugin.getSemanticDiagnostics(container));
    expect(ofContainer.filter((diagnostic) => textOf(diagnostic).includes('NEO_MISSING_PROVIDER'))).toHaveLength(1);

    const ofOther = neo(opened.plugin.getSemanticDiagnostics(other));
    expect(ofOther).toHaveLength(1);
    const diagnostic = ofOther[0];
    if (diagnostic === undefined) throw new Error('diagnostic missing');
    expect(diagnostic.code).toBe(9994);
    expect(textOf(diagnostic)).toContain('analysis failed: useInterface() must have a type argument');
    expect(diagnostic.start).toBe(OTHER_INTERFACE.indexOf('defineBuilderConfig('));
  });

  it('reports NEO_TOKEN_UNSUPPORTED on the registration', () => {
    const one = editor('one-registration', { 'src/other.ts': OTHER_UNRESOLVED });
    const other = fileOf(one.opened, 'src/other.ts');
    const found = neo(one.plugin.getSemanticDiagnostics(other));
    expect(found).toHaveLength(1);
    const diagnostic = found[0];
    if (diagnostic === undefined) throw new Error('diagnostic missing');
    expect(diagnostic.code).toBe(9994);
    expect(textOf(diagnostic)).toContain('NEO_TOKEN_UNSUPPORTED');
    expect(diagnostic.start).toBe(OTHER_UNRESOLVED.indexOf('{ token: Repo }'));

    const twoText = `import { defineBuilderConfig } from '@djodjonx/neosyringe';
import { Repo, Other } from './not-written-yet';
export const other = defineBuilderConfig({ injections: [{ token: Repo }, { token: Other }] });
`;
    const two = editor('two-registrations', { 'src/other.ts': twoText });
    const file = fileOf(two.opened, 'src/other.ts');
    const both = neo(two.plugin.getSemanticDiagnostics(file));
    expect(both).toHaveLength(2);
    expect(both.every((item) => item.code === 9994 && textOf(item).includes('NEO_TOKEN_UNSUPPORTED'))).toBe(true);
    expect(both.map((item) => item.start).sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual(
      [twoText.indexOf('{ token: Repo }'), twoText.indexOf('{ token: Other }')].sort((a, b) => a - b),
    );
  });

  it('shows one analysis-failed diagnostic when the analysis still throws', () => {
    const opened = editor('analysis-failed', { 'src/container.ts': CONTAINER, 'src/usage.ts': USAGE });
    const usage = fileOf(opened.opened, 'src/usage.ts');
    const container = fileOf(opened.opened, 'src/container.ts');
    const first = neo(opened.plugin.getSemanticDiagnostics(usage));
    const second = neo(opened.plugin.getSemanticDiagnostics(usage));
    expect(first).toHaveLength(1);
    expect(second).toHaveLength(1);
    const diagnostic = first[0];
    if (diagnostic === undefined || second[0] === undefined) throw new Error('diagnostic missing');
    expect(textOf(diagnostic).startsWith('[NeoSyringe] analysis failed')).toBe(true);
    expect(diagnostic.code).toBe(9999);
    expect(diagnostic.category).toBe(ts.DiagnosticCategory.Error);
    expect(diagnostic.start).toBe(0);
    expect(textOf(second[0])).toBe(textOf(diagnostic));
    expect(second[0].start).toBe(0);
    expect(second[0].code).toBe(9999);
    const ofContainer = neo(opened.plugin.getSemanticDiagnostics(container));
    expect(ofContainer.filter((item) => item.code === 9995 && textOf(item).includes('NEO_MISSING_PROVIDER'))).toHaveLength(1);
  });
});

describe('an unknown registration key in the editor', () => {
  it('unknown key is reported at the key, start and length', () => {
    const opened = project('unknown', { 'src/container.ts': UNKNOWN });
    const file = opened.files['src/container.ts'];
    if (file === undefined) throw new Error('file missing');
    const plugin = init({ typescript: ts }).create({
      languageService: opened.service,
      project: { getCurrentDirectory: () => opened.root },
    });
    const found = neo(plugin.getSemanticDiagnostics(file));
    expect(found).toHaveLength(1);
    const diagnostic = found[0];
    if (diagnostic === undefined) throw new Error('diagnostic missing');
    expect(diagnostic.category).toBe(ts.DiagnosticCategory.Error);
    expect(textOf(diagnostic)).toContain("NEO_CONFIG_UNSUPPORTED: unknown registration key 'lifecyle'. Did you mean 'lifecycle'?");
    expect(diagnostic.start).toBe(UNKNOWN.indexOf('lifecyle'));
    expect(diagnostic.length).toBe('lifecyle'.length);
  });
});
