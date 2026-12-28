import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';
import init from '../src/index';
import { fixturePath, tokenObjectProgram } from '../../core/tests/helpers/tokenObjectProgram';

/** #582: the editor reports a class imported as a type only, at the registration. */

const K = "export interface IA { id: string }\nexport class A implements IA { id = 'a' }\n";
const HEAD = `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
import type { A, IA } from './k';
const port = useInterface<IA>();
`;
const REGISTRATIONS = [
  '{ token: A }',
  '{ token: port, provider: A }',
  "{ token: port, useFactory: true, dependencies: [A], provider: () => ({ id: 'x' }) }",
];

function messageOf(diagnostic: ts.Diagnostic): string {
  return typeof diagnostic.messageText === 'string' ? diagnostic.messageText : diagnostic.messageText.messageText;
}

function diagnosticsOf(text: string): ts.Diagnostic[] {
  const program = tokenObjectProgram({ 'main.ts': text, 'k.ts': K });
  const service = init({ typescript: ts }).create({
    languageService: { getSemanticDiagnostics: () => [], getProgram: () => program },
    project: { getCurrentDirectory: () => process.cwd(), projectService: { logger: { info: () => {}, loggingEnabled: () => false, startGroup: () => {}, endGroup: () => {} } } },
  } as never);
  return service.getSemanticDiagnostics(fixturePath('main.ts'));
}

describe('LSP class imported as a type only', () => {
  it('A10 editor', () => {
    for (const registration of REGISTRATIONS) {
      const text = `${HEAD}export const box = defineBuilderConfig({ name: 'A', injections: [${registration}] });\n`;

      const found = diagnosticsOf(text).map((diagnostic) => ({
        category: diagnostic.category,
        at: text.slice(diagnostic.start, (diagnostic.start ?? 0) + (diagnostic.length ?? 0)),
        message: messageOf(diagnostic).split('\n')[0],
      }));

      expect(found, registration).toEqual([{
        category: ts.DiagnosticCategory.Error,
        at: registration,
        message: "[NeoSyringe] NEO_TOKEN_UNSUPPORTED: type-only-class 'A' is imported as a type only, so this name holds no class at run time.",
      }]);
    }
  });
});
