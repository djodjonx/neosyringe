import path from 'node:path';
import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';
import init from '../src/index';
import { fixturePath, tokenObjectProgram } from '../../core/tests/helpers/tokenObjectProgram';
import { didYouMean, unresolvedNameAt } from '../../core/tests/helpers/unresolvedProject';

/** #637: the editor reports a name with no value at run time, with the code, the message and the place of the check. */

const R = 'export class Reel { run(): number { return 1; } }\nexport class Other {}\n';

function messageOf(diagnostic: ts.Diagnostic): string {
  return typeof diagnostic.messageText === 'string' ? diagnostic.messageText : diagnostic.messageText.messageText;
}

/** The editor's diagnostics of `main.ts`: the text each one covers, and the first line of its message. */
function diagnosticsOf(text: string): Array<{ at: string; message: string }> {
  const program = tokenObjectProgram({ 'main.ts': text, 'r.ts': R });
  const service = init({ typescript: ts }).create({
    languageService: { getSemanticDiagnostics: () => [], getProgram: () => program },
    project: { getCurrentDirectory: () => process.cwd(), projectService: { logger: { info: () => {}, loggingEnabled: () => false, startGroup: () => {}, endGroup: () => {} } } },
  } as never);
  return service.getSemanticDiagnostics(fixturePath('main.ts')).map((diagnostic) => ({
    at: text.slice(diagnostic.start, (diagnostic.start ?? 0) + (diagnostic.length ?? 0)),
    message: messageOf(diagnostic).split('\n')[0]!,
  }));
}

/** A container that provides an interface with `name`, imported from `./r`, and resolves it too. */
const main = (name: string): string => [
  "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';",
  `import { Reel, ${name === 'Reel' ? 'Other' : name} } from './r';`,
  'interface Base { run(): number }',
  `export const box = defineBuilderConfig({ name: 'A', injections: [{ token: Reel }, { token: useInterface<Base>(), provider: ${name} }] });`,
  `export const answer = () => box.resolve(${name});`,
  '',
].join('\n');

describe('LSP name with no value at run time', () => {
  it('A6 editor', () => {
    const wrong = main('Reell');
    const found = diagnosticsOf(wrong);
    const message = (code: string): string => {
      const full = unresolvedNameAt(path.relative(process.cwd(), fixturePath('main.ts')).replace(/\\/g, '/'), wrong, 'Reell', wrong.indexOf('Reell'), didYouMean('./r', 'Reell', 'Reel'));
      return `[NeoSyringe] ${full.replace('NEO_TOKEN_UNSUPPORTED', code)}`;
    };

    expect(found).toEqual([
      { at: '{ token: useInterface<Base>(), provider: Reell }', message: message('NEO_CONFIG_UNSUPPORTED') },
      { at: 'box.resolve(Reell)', message: message('NEO_TOKEN_UNSUPPORTED') },
    ]);
    expect(diagnosticsOf(main('Reel'))).toEqual([]);
  });
});
