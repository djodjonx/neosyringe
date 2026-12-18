import { describe, expect, it } from 'vitest';
import * as ts from 'typescript';
import * as path from 'path';
import init from '../src/index';

const FILE = path.resolve('/tmp/lsp-class-expression-provider.ts').replace(/\\/g, '/');

const HEAD = `
  import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
  function defineBuilderConfig(config: any) { return config; }
  function useInterface<T>(): any { return null; }
  interface IFoo { bar?: unknown }
  class Bar {}
  class Base { constructor(public bar: Bar) {} }
`;

const FIX_UNSUPPORTED = 'Fix: Rewrite this option in the form the message above accepts: the build reads only forms it can resolve without running your code.';

function programFor(text: string): ts.Program {
  return ts.createProgram({
    rootNames: [FILE],
    options: {},
    host: {
      ...ts.createCompilerHost({}),
      getSourceFile: (name) => name === FILE ? ts.createSourceFile(FILE, text, ts.ScriptTarget.Latest, true) : undefined,
      writeFile: () => {},
      getDefaultLibFileName: () => 'lib.d.ts',
      getCurrentDirectory: () => '/',
      getCanonicalFileName: (f) => f,
      useCaseSensitiveFileNames: () => true,
      getNewLine: () => '\n',
      fileExists: (f) => f === FILE,
      readFile: (f) => f === FILE ? text : undefined,
    },
  });
}

function messageOf(diagnostic: ts.Diagnostic | ts.DiagnosticRelatedInformation): string {
  return typeof diagnostic.messageText === 'string' ? diagnostic.messageText : diagnostic.messageText.messageText;
}

function diagnosticsOf(source: string): { text: string; diagnostics: ts.Diagnostic[] } {
  const text = `${HEAD}${source}`;
  const program = programFor(text);
  const service = init({ typescript: ts }).create({
    languageService: { getSemanticDiagnostics: () => [], getProgram: () => program },
    project: { getCurrentDirectory: () => process.cwd(), projectService: { logger: { info: () => {}, loggingEnabled: () => false, startGroup: () => {}, endGroup: () => {} } } },
  } as never);
  return { text, diagnostics: service.getSemanticDiagnostics(FILE).filter((item) => messageOf(item).includes('NEO_')) };
}

const container = (provider: string): string => `export const c = defineBuilderConfig({ name: 'A', injections: [{ token: useInterface<IFoo>(), provider: ${provider} }] });`;

describe('LSP class expression provider', () => {
  it('editor gives the build verdict', () => {
    for (const expression of [
      'const FooImpl = class implements IFoo { constructor(public bar: Bar) {} };',
      'const FooImpl = class extends Base implements IFoo {};',
    ]) {
      const { text, diagnostics } = diagnosticsOf(`${expression}\n${container('FooImpl')}`);
      expect(diagnostics, expression).toHaveLength(1);
      const [diagnostic] = diagnostics;
      expect(diagnostic?.code, expression).toBe(9995);
      expect(messageOf(diagnostic as ts.Diagnostic), expression).toMatch(/^\[NeoSyringe\] NEO_MISSING_PROVIDER: .*'Bar'/);
      expect(text.slice(diagnostic?.start, (diagnostic?.start ?? 0) + (diagnostic?.length ?? 0)), expression).toBe('token: useInterface<IFoo>()');
      expect((diagnostic?.relatedInformation ?? []).map(messageOf), expression).toEqual([
        'Dependency chain: IFoo -> Bar',
        expect.stringMatching(/^Fix: Register 'Bar' in the same container as 'IFoo'/),
      ]);
    }

    const registered = diagnosticsOf(`const FooImpl = class implements IFoo { constructor(public bar: Bar) {} };
      export const c = defineBuilderConfig({ name: 'A', injections: [{ token: Bar }, { token: useInterface<IFoo>(), provider: FooImpl }] });`);
    expect(registered.diagnostics, 'Bar registered').toEqual([]);

    const unreadable = [
      { provider: 'Mixed', source: 'function WithLog<T extends new (...args: any[]) => object>(base: T) { return class extends base {}; }\nconst Mixed = WithLog(Base);' },
      { provider: 'Ext1', source: 'declare const Ext1: new (bar: Bar) => IFoo;' },
      { provider: 'Alias', source: 'class FooDecl implements IFoo { constructor(public bar: Bar) {} }\nconst Alias = FooDecl;' },
    ];
    for (const { provider, source } of unreadable) {
      const { text, diagnostics } = diagnosticsOf(`${source}\n${container(provider)}`);
      expect(diagnostics, provider).toHaveLength(1);
      const [diagnostic] = diagnostics;
      expect(diagnostic?.code, provider).toBe(9994);
      expect(messageOf(diagnostic as ts.Diagnostic), provider).toMatch(new RegExp(`^\\[NeoSyringe\\] NEO_CONFIG_UNSUPPORTED: .*'${provider}'.*constructor cannot be read`));
      expect(text.slice(diagnostic?.start, (diagnostic?.start ?? 0) + (diagnostic?.length ?? 0)), provider).toBe(provider);
      expect((diagnostic?.relatedInformation ?? []).map(messageOf), provider).toEqual([FIX_UNSUPPORTED]);
    }
  });
});
