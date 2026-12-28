import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { analysisCounters } from '@djodjonx/neosyringe-core/testing';
import init from '../src/index';
import * as ts from 'typescript';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const ROOT = path.join(process.cwd(), 't06-lsp-virtual');
const MAIN = path.join(ROOT, 'usages.ts');
const FOREIGN = path.join(ROOT, 'foreign.ts');
const GENERIC = path.join(ROOT, 'generic.ts');
const MANY = path.join(ROOT, 'many.ts');
const MANY_PLAIN = path.join(ROOT, 'many-plain.ts');
const OVERRIDE_DEF = path.join(ROOT, 'override-def.ts');
const OVERRIDE_PLAIN = path.join(ROOT, 'override-plain.ts');
const TQ_DEF = path.join(ROOT, 'tq-def.ts');
const TQ_OK = path.join(ROOT, 'tq-ok.ts');
const TQ_BAD = path.join(ROOT, 'tq-bad.ts');
const LIST = path.join(ROOT, 'list.ts');
const SCOPE_VALUE = path.join(ROOT, 'scope-value.ts');

const files = new Map<string, string>([
  [MAIN, `
    import { defineBuilderConfig, useInterface, type Container } from '@djodjonx/neosyringe';

    interface IFromA { id: number }

    export const containerB = defineBuilderConfig({
      injections: [],
    });
    containerB.resolve(useInterface<IFromA>());

    function getContainer(): Container {
      return containerB;
    }
    getContainer().resolve(useInterface<IFromA>());
  `],
  [FOREIGN, `
    interface Container { resolve<T>(x: unknown): T }
    declare const ioc: Container;
    class Svc {}
    ioc.resolve(Svc);
  `],
  [GENERIC, `
    import { containerB } from './usages';
    class Missing {}
    containerB.resolve<Missing>(Missing);
  `],
  [MANY, `
    import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';

    interface IBar { id: number }
    interface IFoo { id: number }
    class BarImpl implements IBar { id = 2 }

    export const containerM = defineBuilderConfig({
      injections: [{ token: useInterface<IBar>(), provider: BarImpl }],
    });
    containerM.resolveMany([useInterface<IBar>(), useInterface<IFoo>()]);
    const bag = { resolveMany(tokens: unknown[]): unknown[] { return tokens; } };
    bag.resolveMany([useInterface<IFoo>()]);
    const list = [useInterface<IFoo>()];
    containerM.resolveMany(list);
  `],
  // No defineBuilderConfig / definePartialConfig text: only the text of the resolveMany call brings the file to the analysis.
  [MANY_PLAIN, `
    import { containerB } from './usages';
    class Missing {}
    containerB.resolveMany([Missing]);
  `],
  [OVERRIDE_DEF, `
    import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
    export class Foo { run(): number { return 1; } }
    class Fake { run(): number { return 2; } }
    export const containerO = defineBuilderConfig({ injections: [{ token: useInterface<Foo>(), provider: Fake }] });
  `],
  // No defineBuilderConfig / definePartialConfig text and no resolve call: only the text of the override call.
  [OVERRIDE_PLAIN, `
    import { containerO, Foo } from './override-def';
    containerO.override(Foo, () => new Foo());
  `],
  [TQ_DEF, `
    import { defineBuilderConfig } from '@djodjonx/neosyringe';
    export class A {}
    export class B {}
    export const container = defineBuilderConfig({ injections: [{ token: A }] });
  `],
  [TQ_OK, `
    import { container as main, A } from './tq-def';
    export const registered = (c: typeof main) => c.resolve(A);
  `],
  [TQ_BAD, `
    import { container as main, B } from './tq-def';
    export const missing = (c: typeof main) => c.resolve(B);
  `],
  [LIST, `
    import { defineBuilderConfig } from '@djodjonx/neosyringe';
    class Plain {}
    export const containerL = defineBuilderConfig({ injections: [{ token: Plain }] });
    containerL.resolveAll(Plain);
  `],
  [SCOPE_VALUE, `
    import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
    interface Request { id: string }
    export const requests = defineBuilderConfig({ scopeInputs: [useInterface<Request>()], injections: [] });
    requests.createScope({ values: [{ token: useInterface<Request>(), useValue: { userId: 1 } }] });
  `],
]);

describe('LSP resolution usages', () => {
  mkdirSync(ROOT, { recursive: true });
  for (const [fileName, text] of files) writeFileSync(fileName, text);

  const program = ts.createProgram([...files.keys()], {
    target: ts.ScriptTarget.ES2020,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    strict: true,
    skipLibCheck: true,
    noEmit: true,
    baseUrl: REPO,
    paths: { '@djodjonx/neosyringe': ['packages/neosyringe/src/index.ts'] },
  });

  const modules = { typescript: ts };
  const pluginFactory = init(modules);
  const proxy = pluginFactory.create({
    languageService: {
      getSemanticDiagnostics: () => [],
      getProgram: () => program,
    },
    project: {
      getCurrentDirectory: () => process.cwd(),
      projectService: {
        logger: {
          info: () => {},
          loggingEnabled: () => false,
          startGroup: () => {},
          endGroup: () => {},
        },
      },
    },
  } as any);

  afterAll(() => {
    rmSync(ROOT, { recursive: true, force: true });
  });

  function neoDiagnostics(fileName: string): ts.Diagnostic[] {
    return proxy.getSemanticDiagnostics(fileName).filter((item) =>
      typeof item.messageText === 'string' && item.messageText.includes('[NeoSyringe]'),
    );
  }

  it('reports a known-container miss and a strict unknown receiver as errors', () => {
    const diagnostics = neoDiagnostics(MAIN);
    const missing = diagnostics.find((item) =>
      typeof item.messageText === 'string' && item.messageText.includes('NEO_MISSING_PROVIDER'),
    );
    const unknown = diagnostics.find((item) =>
      typeof item.messageText === 'string' && item.messageText.includes('NEO_UNKNOWN_CONTAINER'),
    );

    expect(missing?.category).toBe(ts.DiagnosticCategory.Error);
    expect(missing?.messageText).toContain("NEO_MISSING_PROVIDER: 'IFromA'");
    expect(unknown?.category).toBe(ts.DiagnosticCategory.Error);
    expect(unknown?.messageText).toContain('NEO_UNKNOWN_CONTAINER');
  });

  it('reports a plain resolveAll', () => {
    const diagnostics = neoDiagnostics(LIST);

    expect(diagnostics.map((item) => [item.category, item.start])).toEqual([[ts.DiagnosticCategory.Error, files.get(LIST)!.indexOf('containerL.resolveAll')]]);
    expect(diagnostics[0]!.messageText).toContain("NEO_MULTI_REQUIRES_RESOLVE_ALL: 'Plain' is registered without multi: true; the list is empty");
  });

  // #579: a build reads the compiler's errors of the source program inside a scope call. The editor shows that program already.
  it('adds no diagnostic of its own to a wrong scope value the compiler reports', () => {
    expect(program.getSemanticDiagnostics(program.getSourceFile(SCOPE_VALUE)).map((item) => item.code)).toEqual([2322]);
    expect(neoDiagnostics(SCOPE_VALUE)).toEqual([]);
  });

  it('T06-F1 foreign Container type reports nothing', () => {
    const diagnostics = neoDiagnostics(FOREIGN);
    expect(diagnostics.filter((item) =>
      typeof item.messageText === 'string' && item.messageText.includes('NEO_UNKNOWN_CONTAINER'),
    )).toHaveLength(0);
  });

  it('T06-F8 explicit generic resolve without a NeoSyringe import', () => {
    const diagnostics = neoDiagnostics(GENERIC);
    const missing = diagnostics.find((item) =>
      typeof item.messageText === 'string' && item.messageText.includes('NEO_MISSING_PROVIDER'),
    );
    expect(missing?.category).toBe(ts.DiagnosticCategory.Error);
    expect(missing?.messageText).toContain('Missing');
  });

  it('E17-P11 resolveMany reports the missing element at its own position, ignores a homonym and flags a dynamic list', () => {
    const text = files.get(MANY) ?? '';
    const diagnostics = neoDiagnostics(MANY);
    const message = (item: ts.Diagnostic): string => (typeof item.messageText === 'string' ? item.messageText : '');
    const missing = diagnostics.filter((item) => message(item).includes('NEO_MISSING_PROVIDER'));
    const unknown = diagnostics.filter((item) => message(item).includes('NEO_UNKNOWN_CONTAINER'));
    expect(missing).toHaveLength(1);
    expect(missing[0]?.category).toBe(ts.DiagnosticCategory.Error);
    expect(message(missing[0]!)).toContain("NEO_MISSING_PROVIDER: 'IFoo'");
    expect(missing[0]?.start).toBe(text.indexOf('useInterface<IFoo>()]'));
    expect(unknown).toHaveLength(1);
    expect(unknown[0]?.category).toBe(ts.DiagnosticCategory.Error);
    expect(message(unknown[0]!)).toContain('NEO_UNKNOWN_CONTAINER: resolveMany tokens are not a literal list');
    expect(unknown[0]?.start).toBe(text.indexOf('list);'));
  });

  it('a file with only an override call reports a class the container cannot map', () => {
    const messages = neoDiagnostics(OVERRIDE_PLAIN).map((item) => String(item.messageText));

    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('the class Foo is written here');
  });

  it('T06-TQ7 editor verdict on typeof receiver', () => {
    const text = files.get(TQ_BAD) ?? '';
    const message = (item: ts.Diagnostic): string => (typeof item.messageText === 'string' ? item.messageText : '');
    const ok = neoDiagnostics(TQ_OK);
    const bad = neoDiagnostics(TQ_BAD);

    expect(ok.map(message)).toEqual([]);
    expect(bad).toHaveLength(1);
    expect(bad[0]?.category).toBe(ts.DiagnosticCategory.Error);
    expect(message(bad[0]!)).toMatch(/NEO_MISSING_PROVIDER: 'B' is not in container 'container'/);
    expect(bad[0]?.start).toBe(text.indexOf('c.resolve(B)'));
  });

  it('E17-P11lsp a file with only a resolveMany call is analysed and reports the element position', () => {
    const text = files.get(MANY_PLAIN) ?? '';
    const missing = neoDiagnostics(MANY_PLAIN).filter((item) =>
      typeof item.messageText === 'string' && item.messageText.includes('NEO_MISSING_PROVIDER'),
    );
    expect(missing).toHaveLength(1);
    expect(missing[0]?.category).toBe(ts.DiagnosticCategory.Error);
    expect(missing[0]?.start).toBe(text.indexOf('Missing]'));
  });
});

// Issue 97: a file whose only `resolve` calls are not on a container builds no project-wide collection.
// Each test owns a real language service over a temp directory. File names use `/` on every platform.
describe('LSP resolve gate', () => {
  const neosyringeSource = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../neosyringe/src/index.ts').replace(/\\/g, '/');
  const containerText = "import { defineBuilderConfig } from '@djodjonx/neosyringe';\nclass Dup {}\nexport const container = defineBuilderConfig({ injections: [{ token: Dup }, { token: Dup }] });\n";
  const pathTypesText = "declare module 'node:path' { export function resolve(...paths: string[]): string; }\n";
  const utilText = "import * as path from 'node:path';\nexport const later = (): Promise<number> => Promise.resolve(1);\nexport const joined = (p: string): string => path.resolve(p);\n";
  const consumerText = "import { container } from './container';\nclass Unregistered {}\ncontainer.resolve(Unregistered);\n";
  const foreignText = 'interface Container { resolve<T>(x: unknown): T }\ndeclare const ioc: Container;\nclass Svc {}\nioc.resolve(Svc);\n';
  // No defineBuilderConfig and no `.resolve(`: only definePartialConfig brings this file to the analysis.
  const partialText = "import { definePartialConfig } from '@djodjonx/neosyringe';\nexport const partial = definePartialConfig({ injections: [], scopeInputs: [] });\n";

  let root = '';
  let service: ts.LanguageService | undefined;
  let plugin: ts.LanguageService | undefined;
  let containerFile = '';
  let utilFile = '';
  let consumerFile = '';
  let foreignFile = '';
  let partialFile = '';
  const texts = new Map<string, string>();
  const versions = new Map<string, number>();
  // tsserver reports one project version until a file changes. Without it this host builds a new program on every call.
  let projectVersion = 0;

  function slash(name: string): string {
    return name.replace(/\\/g, '/');
  }

  beforeEach(() => {
    root = slash(realpathSync(mkdtempSync(path.join(tmpdir(), 'neo-lsp-gate-'))));
    texts.clear();
    versions.clear();
    projectVersion = 0;
    const write = (name: string, text: string): string => {
      const fileName = `${root}/${name}`;
      writeFileSync(fileName, text);
      texts.set(fileName, text);
      versions.set(fileName, 0);
      return fileName;
    };
    write('node-path.d.ts', pathTypesText);
    containerFile = write('container.ts', containerText);
    utilFile = write('util.ts', utilText);
    consumerFile = write('consumer.ts', consumerText);
    foreignFile = write('foreign.ts', foreignText);
    partialFile = write('partial.ts', partialText);

    const options: ts.CompilerOptions = {
      strict: true,
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      types: [],
      skipLibCheck: true,
      baseUrl: root,
      paths: { '@djodjonx/neosyringe': [neosyringeSource] },
    };
    const host: ts.LanguageServiceHost = {
      getScriptFileNames: () => [...texts.keys()],
      getProjectVersion: () => String(projectVersion),
      getScriptVersion: (name) => String(versions.get(slash(name)) ?? 0),
      getScriptSnapshot: (name) => {
        const text = texts.get(slash(name)) ?? ts.sys.readFile(name);
        return text === undefined ? undefined : ts.ScriptSnapshot.fromString(text);
      },
      getCurrentDirectory: () => root,
      getCompilationSettings: () => options,
      getDefaultLibFileName: (settings) => ts.getDefaultLibFilePath(settings),
      fileExists: (name) => texts.has(slash(name)) || ts.sys.fileExists(name),
      readFile: (name) => texts.get(slash(name)) ?? ts.sys.readFile(name),
      readDirectory: (dir, extensions, exclude, include, depth) => ts.sys.readDirectory(dir, extensions, exclude, include, depth),
      directoryExists: (dir) => ts.sys.directoryExists(dir),
    };
    service = ts.createLanguageService(host, ts.createDocumentRegistry());
    plugin = init({ typescript: ts }).create({
      languageService: service,
      project: { getCurrentDirectory: () => root },
    });
  });

  afterEach(() => {
    service?.dispose();
    service = undefined;
    plugin = undefined;
    if (root) rmSync(root, { recursive: true, force: true });
    root = '';
  });

  function edit(fileName: string, text: string): void {
    writeFileSync(fileName, text);
    texts.set(fileName, text);
    versions.set(fileName, (versions.get(fileName) ?? 0) + 1);
    projectVersion += 1;
  }

  function ask(fileName: string): { delta: number; diagnostics: readonly ts.Diagnostic[] } {
    const language = plugin;
    if (!language) throw new Error('missing language service');
    const before = analysisCounters().collections;
    const diagnostics = language.getSemanticDiagnostics(fileName);
    return { delta: analysisCounters().collections - before, diagnostics };
  }

  function neoOf(diagnostics: readonly ts.Diagnostic[]): ts.Diagnostic[] {
    return diagnostics.filter((item) => {
      const message = typeof item.messageText === 'string' ? item.messageText : item.messageText.messageText;
      return message.includes('[NeoSyringe]');
    });
  }

  function outline(diagnostics: readonly ts.Diagnostic[]): Array<{ code: number; start: number | undefined; message: string }> {
    return diagnostics.map((item) => ({
      code: item.code,
      start: item.start,
      message: typeof item.messageText === 'string' ? item.messageText : item.messageText.messageText,
    }));
  }

  it('an ordinary file builds zero collections', () => {
    const language = service;
    if (!language) throw new Error('missing language service');
    const first = ask(utilFile);
    const raw = language.getSemanticDiagnostics(utilFile);
    expect(first.delta).toBe(0);
    expect(raw).toEqual([]);
    expect(outline(first.diagnostics)).toEqual(outline(raw));
    expect(neoOf(first.diagnostics)).toEqual([]);

    edit(utilFile, `${utilText}export const again = 1;\n`);
    const second = ask(utilFile);
    expect(second.delta).toBe(0);
    expect(neoOf(second.diagnostics)).toEqual([]);
  }, 5000);

  it('a consumer file builds one collection and reports the missing provider', () => {
    const first = ask(consumerFile);
    const missing = neoOf(first.diagnostics).find((item) =>
      typeof item.messageText === 'string' && item.messageText.includes('NEO_MISSING_PROVIDER'),
    );
    expect(first.delta).toBe(1);
    expect(missing?.category).toBe(ts.DiagnosticCategory.Error);
    expect(missing?.messageText).toContain("NEO_MISSING_PROVIDER: 'Unregistered'");
    expect(missing?.start).toBe(consumerText.indexOf('container.resolve'));
    expect(slash(missing?.file?.fileName ?? '')).toBe(consumerFile);

    const second = ask(consumerFile);
    expect(second.delta).toBe(0);
    expect(neoOf(second.diagnostics).some((item) =>
      typeof item.messageText === 'string' && item.messageText.includes('NEO_MISSING_PROVIDER'),
    )).toBe(true);
  }, 5000);

  it('a file that holds a container builds one collection', () => {
    // The fixture has no `.resolve(` text: defineBuilderConfig alone brings the file to the analysis.
    const result = ask(containerFile);
    const duplicate = neoOf(result.diagnostics).find((item) =>
      typeof item.messageText === 'string' && item.messageText.includes('NEO_DUPLICATE_PROVIDER'),
    );
    const second = containerText.lastIndexOf('{ token: Dup }');
    expect(result.delta).toBe(1);
    expect(duplicate?.category).toBe(ts.DiagnosticCategory.Error);
    expect(duplicate?.messageText).toBe("[NeoSyringe] NEO_DUPLICATE_PROVIDER: Duplicate registration: 'Dup' is already registered.");
    expect(duplicate?.start).toBe(containerText.indexOf('token', second));
  }, 5000);

  it('a file that holds only a partial config builds one collection', () => {
    const result = ask(partialFile);
    const unsupported = neoOf(result.diagnostics).find((item) =>
      typeof item.messageText === 'string' && item.messageText.includes('NEO_CONFIG_UNSUPPORTED'),
    );
    expect(result.delta).toBe(1);
    expect(unsupported?.messageText).toBe('[NeoSyringe] NEO_CONFIG_UNSUPPORTED: scopeInputs is not supported in a partial config in this version: declare it on the builder.');
    expect(unsupported?.start).toBe(partialText.indexOf('scopeInputs'));
  }, 5000);

  it('a foreign Container receiver builds zero collections and reports nothing', () => {
    const result = ask(foreignFile);
    expect(result.delta).toBe(0);
    expect(neoOf(result.diagnostics)).toEqual([]);
  }, 5000);
});
