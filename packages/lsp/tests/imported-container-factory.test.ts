import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';
import init from '../src/index';
import { fixturePath, tokenObjectProgram } from '../../core/tests/helpers/tokenObjectProgram';

/** #581: the editor reports a factory that resolves from a container of another file, at the registration. */

const K = `import { defineBuilderConfig } from '@djodjonx/neosyringe';
export class Db { q = 'row' }
export const kernel = defineBuilderConfig({ name: 'Kernel', injections: [{ token: Db }] });
`;
const REGISTRATION = '{ token: S, useFactory: true, dependencies: [], provider: () => new S(kernel.resolve(Db).q) }';
const MAIN = `import { defineBuilderConfig } from '@djodjonx/neosyringe';
import { Db, kernel } from './k';
class S { constructor(readonly q: string) {} }
export const app = defineBuilderConfig({ name: 'App', injections: [${REGISTRATION}] });
`;

function messageOf(diagnostic: ts.Diagnostic): string {
  return typeof diagnostic.messageText === 'string' ? diagnostic.messageText : diagnostic.messageText.messageText;
}

describe('LSP imported container in a factory', () => {
  it('the editor reports a resolve on an imported container', () => {
    const program = tokenObjectProgram({ 'main.ts': MAIN, 'k.ts': K });
    const service = init({ typescript: ts }).create({
      languageService: { getSemanticDiagnostics: () => [], getProgram: () => program },
      project: { getCurrentDirectory: () => process.cwd(), projectService: { logger: { info: () => {}, loggingEnabled: () => false, startGroup: () => {}, endGroup: () => {} } } },
    } as never);

    const found = service.getSemanticDiagnostics(fixturePath('main.ts')).map((diagnostic) => ({
      category: diagnostic.category,
      at: MAIN.slice(diagnostic.start, (diagnostic.start ?? 0) + (diagnostic.length ?? 0)),
      message: messageOf(diagnostic).split('\n')[0],
    }));

    expect(found).toEqual([{
      category: ts.DiagnosticCategory.Error,
      at: REGISTRATION,
      message: "[NeoSyringe] NEO_UNDECLARED_FACTORY_DEP: factory 'S' resolves a captured container instead of its context.",
    }]);
  });
});
