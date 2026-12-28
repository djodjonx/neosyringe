import { realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ts from 'typescript';
import { beforeAll, describe, expect, it } from 'vitest';
import { Analyzer } from '../../src/analyzer/index';
import { Generator } from '../../src/generator/Generator';
import { warmLibCache } from '../fastProgram';
import { analysisContext } from '../helpers/analysisContext';
import { named, programOf } from '../helpers/t00-contract';

/**
 * #593: the debug getters of the typed path declare no global. The generated module of both emitters type-checks in a
 * project with no Node types, and in one that loads them.
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const NODE_TYPES = path.dirname(
  createRequire(path.join(realpathSync(path.join(ROOT, 'node_modules/vitest')), 'package.json')).resolve('@types/node/package.json'),
);
const DIR = '/virtual/debug-getter-types';
const USER = `${DIR}/box.ts`;
const BODY = `
  export interface ILogger { log(message: string): void }
  export class ConsoleLogger implements ILogger { log(_message: string): void {} }
  export class UserService { constructor(readonly logger: ILogger) {} }
  export const box = defineBuilderConfig({
    name: 'Box',
    injections: [{ token: useInterface<ILogger>(), provider: ConsoleLogger }, { token: UserService }],
  });
`;
/** The analyzer reads the markers by their import. The type check declares them, so the runtime sources are no input of it. */
const ANALYZED = `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';${BODY}`;
const CHECKED = `declare function defineBuilderConfig<T>(config: T): T;\ndeclare function useInterface<T>(): T;${BODY}`;

function generated(emitter: 'reference' | 'optimized'): string {
  const graphs = new Analyzer(programOf(USER, ANALYZED), analysisContext()).extractAll();
  return new Generator(named(graphs, 'box'), {
    directSymbolNames: false,
    outputDir: DIR,
    typed: true,
    debugHelpers: true,
    emitter,
  }).generate();
}

/** Every diagnostic of a program of the user file and `output`, and whether the program loaded the Node types. */
function checked(output: string, types: string[]): { diagnostics: string[]; nodeTypes: boolean } {
  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    allowImportingTsExtensions: true,
    noEmit: true,
    strict: true,
    noPropertyAccessFromIndexSignature: true,
    noUncheckedIndexedAccess: true,
    exactOptionalPropertyTypes: true,
    lib: ['lib.es2022.d.ts'],
    types,
    typeRoots: [path.dirname(NODE_TYPES)],
  };
  const files = new Map([[USER, CHECKED], [`${DIR}/box.out.ts`, output]]);
  const host = ts.createCompilerHost(options);
  const read = host.getSourceFile.bind(host);
  const exists = host.fileExists.bind(host);
  const directoryExists = host.directoryExists?.bind(host);
  host.getSourceFile = (name, languageVersion, onError, shouldCreateNewSourceFile) => {
    const text = files.get(name);
    if (text !== undefined) return ts.createSourceFile(name, text, languageVersion, true);
    return read(name, languageVersion, onError, shouldCreateNewSourceFile);
  };
  host.fileExists = (name) => files.has(name) || exists(name);
  host.directoryExists = (name) => name === DIR || (directoryExists?.(name) ?? false);
  const program = ts.createProgram([...files.keys()], options, host);
  return {
    diagnostics: ts.getPreEmitDiagnostics(program).map((diagnostic) => `TS${diagnostic.code} ${ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')}`),
    nodeTypes: program.getSourceFiles().some((file) => file.fileName.endsWith('/globals.d.ts') && file.fileName.includes('@types')),
  };
}

describe('debug getter types', () => {
  beforeAll(() => {
    warmLibCache();
  });

  it('the typed debug getters type-check with and without the Node types', () => {
    for (const emitter of ['optimized', 'reference'] as const) {
      const output = generated(emitter);
      expect(output, `${emitter}: the getters list the tokens`).toContain('"dependencies"');
      for (const types of [[], ['node']]) {
        const label = `${emitter}, types ${JSON.stringify(types)}`;
        const result = checked(output, types);
        expect(result.nodeTypes, `${label}: the Node types are loaded`).toBe(types.length > 0);
        expect(result.diagnostics, label).toEqual([]);
      }
    }
  }, 120_000);
});
