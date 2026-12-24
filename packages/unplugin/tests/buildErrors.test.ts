import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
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

/** An analysis error anchored on the `{ ... }` of the injection at `line` (1-based): plain fields only, no compiler object. */
function errorAt(line: number, fields: Pick<AnalysisError, 'type' | 'message' | 'code' | 'context'>): AnalysisError {
  const lines = TEXT.split('\n');
  const text = (lines[line - 1] ?? '').trim().replace(/,$/, '');
  const start = lines.slice(0, line - 1).reduce((offset, row) => offset + row.length + 1, 0) + 4;
  return { ...fields, origin: { file: FILE, start, length: text.length }, line: line - 1, character: 4 };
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

  // Windows gives one folder two names (`RUNNER~1` is `runneradmin`), and Vite 8.4 passes its root by the other one than the
  // program. A disk that ignores case gives two names too, on macOS as well.
  it.runIf(existsSync(fileURLToPath(import.meta.url).toUpperCase()))('formatBuildErrors names the file below the root when the two are named differently', () => {
    const root = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'neo-names-')));
    try {
      mkdirSync(path.join(root, 'src'));
      writeFileSync(path.join(root, 'src/container.ts'), '');
      const other = path.join(path.dirname(root), path.basename(root).toUpperCase(), 'src/container.ts');
      const error = DUPLICATE();
      expect(formatBuildErrors([{ ...error, origin: { ...error.origin, file: other } }], root)).toMatch(/^src\/container\.ts:/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('formatBuildErrors prints an error without code', () => {
    const uncoded = errorAt(3, { type: 'type-mismatch', message: 'Type mismatch on the first token.' });
    expect(formatBuildErrors([uncoded], ROOT)).toBe([
      'src/container.ts:3:5 error type-mismatch',
      'Type mismatch on the first token.',
    ].join('\n'));
  });
});
