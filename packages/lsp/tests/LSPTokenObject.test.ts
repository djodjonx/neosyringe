import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';
import init from '../src/index';
import { fixturePath, tokenObjectProgram } from '../../core/tests/helpers/tokenObjectProgram';

/**
 * `Logger` is read by destructuring: an interface token the editor cannot follow to its `useInterface<ILogger>()` call.
 * The editor gives the build verdict: `NEO_TOKEN_UNSUPPORTED`, on the token and not on the registration around it.
 */
const HEAD = `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
import { ConsoleLogger, type ILogger } from './shared';
const TOKENS = { Logger: useInterface<ILogger>() } as const;
const { Logger } = TOKENS;
`;

const REGISTRATION = `${HEAD}export const c = defineBuilderConfig({ name: 'A', injections: [{ token: Logger, provider: ConsoleLogger }] });\n`;
const USE_SITE = `${HEAD}export const c = defineBuilderConfig({ name: 'A', injections: [] });\nc.resolve(Logger);\n`;

function messageOf(diagnostic: ts.Diagnostic): string {
  return typeof diagnostic.messageText === 'string' ? diagnostic.messageText : diagnostic.messageText.messageText;
}

function diagnosticsOf(text: string): ts.Diagnostic[] {
  const program = tokenObjectProgram({ 'main.ts': text });
  const service = init({ typescript: ts }).create({
    languageService: { getSemanticDiagnostics: () => [], getProgram: () => program },
    project: { getCurrentDirectory: () => process.cwd(), projectService: { logger: { info: () => {}, loggingEnabled: () => false, startGroup: () => {}, endGroup: () => {} } } },
  } as never);
  return service.getSemanticDiagnostics(fixturePath('main.ts')).filter((item) => messageOf(item).includes('NEO_TOKEN_UNSUPPORTED'));
}

describe('LSP token object', () => {
  it('the editor reports the refused token', () => {
    for (const [name, text, needle] of [
      ['registration', REGISTRATION, 'Logger, provider'],
      ['use site', USE_SITE, 'Logger);'],
    ] as const) {
      const diagnostics = diagnosticsOf(text);

      expect(diagnostics, name).toHaveLength(1);
      const [diagnostic] = diagnostics as [ts.Diagnostic];
      expect(messageOf(diagnostic), name).toMatch(/^\[NeoSyringe\] NEO_TOKEN_UNSUPPORTED: interface-token-unfollowed/);
      expect(diagnostic.category, name).toBe(ts.DiagnosticCategory.Error);
      expect(text.slice(diagnostic.start, (diagnostic.start ?? 0) + (diagnostic.length ?? 0)), name).toBe('Logger');
      expect(diagnostic.start, name).toBe(text.indexOf(needle));
    }
  });
});
