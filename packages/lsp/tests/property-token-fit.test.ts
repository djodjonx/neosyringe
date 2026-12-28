import { describe, expect, it } from 'vitest';
import * as ts from 'typescript';
import * as path from 'path';
import init from '../src/index';

// #580, A9 (MG-65): the editor reports the error of the build.

const FILE = path.resolve('/tmp/lsp-property-token-fit.ts').replace(/\\/g, '/');

const SOURCE = `
  import { defineBuilderConfig, useProperty } from '@djodjonx/neosyringe';
  function defineBuilderConfig(config: any) { return config; }
  function useProperty<T>(owner: unknown, name: string): any { return null; }
  class Pricing { constructor(public rate: number) {} }
  export const app = defineBuilderConfig({ injections: [{ token: useProperty<string>(Pricing, 'rate'), useValue: '0.2' }] });
`;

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

const messageOf = (diagnostic: ts.Diagnostic): string => ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n');

describe('LSP property token', () => {
  it('the editor reports a misfit token', () => {
    const program = programFor(SOURCE);
    const service = init({ typescript: ts }).create({
      languageService: { getSemanticDiagnostics: () => [], getProgram: () => program },
      project: { getCurrentDirectory: () => process.cwd(), projectService: { logger: { info: () => {}, loggingEnabled: () => false, startGroup: () => {}, endGroup: () => {} } } },
    } as never);

    const diagnostics = service.getSemanticDiagnostics(FILE).filter((item) => messageOf(item).includes('[NeoSyringe]'));

    expect(diagnostics.map((item) => [messageOf(item), SOURCE.slice(item.start, (item.start ?? 0) + (item.length ?? 0))])).toEqual([
      [
        expect.stringContaining("useProperty<string>(Pricing, 'rate') does not fit parameter 'rate' of 'Pricing', which is 'number'."),
        expect.stringContaining("useProperty<string>(Pricing, 'rate')"),
      ],
    ]);
  });
});
