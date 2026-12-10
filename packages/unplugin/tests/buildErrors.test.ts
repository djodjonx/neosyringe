import path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as ts from 'typescript';
import type { AnalysisError } from '@djodjonx/neosyringe-core/analyzer';
import { formatBuildErrors } from '../src/buildErrors';

const ROOT = path.resolve('/project');
const FILE = path.join(ROOT, 'src/container.ts');
const TEXT = [
  'export const container = defineBuilderConfig({',
  '  injections: [',
  '    { token: ILogger },',
  '    { token: ILogger },',
  '    { token: NeedsOther },',
  '  ],',
  '});',
  '',
].join('\n');

/** An analysis error anchored on the `{ ... }` of the injection at `line` (1-based). */
function errorAt(line: number, fields: Omit<AnalysisError, 'node' | 'sourceFile'>): AnalysisError {
  const sourceFile = ts.createSourceFile(FILE, TEXT, ts.ScriptTarget.Latest, true);
  const start = sourceFile.getPositionOfLineAndCharacter(line - 1, 4);
  let found: ts.Node | undefined;
  const visit = (node: ts.Node): void => {
    if (found === undefined && node.getStart(sourceFile) === start && ts.isObjectLiteralExpression(node)) found = node;
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  if (found === undefined) throw new Error(`no injection at line ${line}`);
  return { ...fields, node: found, sourceFile };
}

const DUPLICATE = (): AnalysisError =>
  errorAt(4, {
    type: 'duplicate',
    code: 'NEO_DUPLICATE_PROVIDER',
    message: "Duplicate registration: 'ILogger' is already registered.",
    context: { tokenText: 'ILogger' },
  });

const MISSING = (): AnalysisError =>
  errorAt(5, {
    type: 'missing',
    code: 'NEO_MISSING_PROVIDER',
    message: "Missing injection: 'IOther' required by 'NeedsOther' is not registered in this builder nor its parents/extends",
    context: { tokenText: 'IOther', chain: ['NeedsOther', 'IOther'] },
  });

describe('formatBuildErrors', () => {
  it('formatBuildErrors one error', () => {
    expect(formatBuildErrors([DUPLICATE()], ROOT)).toBe([
      'src/container.ts:4:5 error NEO_DUPLICATE_PROVIDER',
      "Duplicate registration: 'ILogger' is already registered.",
      "Fix: Keep one declaration of 'ILogger': remove the duplicate.",
    ].join('\n'));
  });

  it('formatBuildErrors joins two blocks', () => {
    expect(formatBuildErrors([DUPLICATE(), MISSING()], ROOT)).toBe([
      'src/container.ts:4:5 error NEO_DUPLICATE_PROVIDER',
      "Duplicate registration: 'ILogger' is already registered.",
      "Fix: Keep one declaration of 'ILogger': remove the duplicate.",
      '',
      'src/container.ts:5:5 error NEO_MISSING_PROVIDER',
      "Missing injection: 'IOther' required by 'NeedsOther' is not registered in this builder nor its parents/extends",
      'Dependency chain: NeedsOther -> IOther',
      "Fix: Register 'IOther' in the same container as 'NeedsOther', in a parent container (useContainer) or in an extended partial.",
    ].join('\n'));
  });

  it('formatBuildErrors prints an error without code', () => {
    const uncoded = errorAt(3, { type: 'type-mismatch', message: 'Type mismatch on the first token.' });
    expect(formatBuildErrors([uncoded], ROOT)).toBe([
      'src/container.ts:3:5 error type-mismatch',
      'Type mismatch on the first token.',
    ].join('\n'));
  });
});
