import { afterEach, describe, expect, it } from 'vitest';
import { Analyzer } from '../../src/analyzer/Analyzer';
import { Generator } from '../../src/generator/Generator';
import { TSContext } from '../../src/TSContext';
import { memoryProgram } from '../helpers/memoryModules';
import { analysisContext } from '../helpers/analysisContext';

/**
 * Topic 10, line endings. A file checked out with CRLF and the same file with LF are one container: the offset the
 * identity names the declaration by does not depend on how the lines end.
 */

const ROOT = '/virtual/t09-capture';

afterEach(() => TSContext.reset());

const CONTAINER = [
  "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
  "import { Logger } from './logger';",
  '',
  '// a comment that moves the call down',
  '// by a few more lines',
  '',
  'export const container = defineBuilderConfig({',
  '  injections: [{ token: Logger }],',
  '});',
  '',
];

const LOGGER = 'export class Logger {}\n';

function generated(lineEnding: string): { suffix: string | undefined; code: string } {
  const files = new Map([
    [`${ROOT}/container.ts`, CONTAINER.join(lineEnding)],
    [`${ROOT}/logger.ts`, LOGGER],
  ]);
  const graph = new Analyzer(memoryProgram(files), analysisContext({ root: ROOT })).extract();
  const code = new Generator(graph, {
    directSymbolNames: true,
    debugHelpers: false,
    testOverrides: false,
    emitter: 'reference',
    identity: { root: ROOT },
  }).generate();
  return { suffix: code.match(/class NeoContainer_([0-9a-f]{24})/)?.[1], code };
}

describe('T10 line endings', () => {
  it('T10-D1 LF and CRLF copies of one container give the same suffix and public ids', () => {
    const lf = generated('\n');
    const crlf = generated('\r\n');
    expect(lf.suffix).toMatch(/^[0-9a-f]{24}$/);
    expect(crlf.suffix).toBe(lf.suffix);
    expect(crlf.code).toBe(lf.code);
  });
});
