import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import * as ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import { Analyzer, toTsDiagnostic, type AnalysisError } from '../../packages/core/src/analyzer/index';
import { buildJsonReport } from '../../packages/cli/src/report';
import { buildErrorOf, formatBuildErrors, type NeoBuildError } from '../../packages/unplugin/src/buildErrors';
import { buildViteAt } from './helpers/bundler-builds';
import { GOLDEN_ROOT, REPO_ROOT, goldenCases } from './helpers/golden-corpus';
import { viewOf } from './helpers/golden-outputs';
import { closeView } from './helpers/program-view';
import { holdsCompilerObject, located } from './helpers/plain-error';

// #326: the same error holds the same plain position in every host. Acceptance line -> test:
// A5 span hosts::plugin text of every diag case
// A6 span hosts::a duplicate has one position in three hosts
// A7 span hosts::a Vite build error holds plain errors

const SLOW = 300_000;

function errorsOf(name: string): { errors: AnalysisError[] } {
  const golden = goldenCases().find((candidate) => candidate.name === name);
  if (golden === undefined) throw new Error(`no corpus case ${name}`);
  const view = viewOf(golden);
  const validation = name === 'diag-NEO_CLOSED_REQUIRES_STRICT' ? 'compatible' : 'strict';
  try {
    return { errors: new Analyzer(view, { root: GOLDEN_ROOT, validation }).extractAllErrors() };
  } finally {
    closeView(view);
  }
}

const trees: string[] = [];
afterEach(() => {
  for (const dir of trees.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe('span hosts', () => {
  it('plugin text of every diag case', { timeout: SLOW }, () => {
    // The texts were taken from the analyzer on the base, before the change (#326): the text does not move.
    const expected = JSON.parse(readFileSync(path.join(REPO_ROOT, 'tests/ci/fixtures/diagnostic-spans/plugin-text.json'), 'utf8')) as Record<string, string>;
    const cases = goldenCases().filter((golden) => golden.kind === 'diagnostic').map((golden) => golden.name);
    expect(Object.keys(expected).sort()).toEqual([...cases].sort());
    const actual: Record<string, string> = {};
    const withObjects: string[] = [];
    for (const name of cases) {
      const { errors } = errorsOf(name);
      actual[name] = formatBuildErrors(errors, GOLDEN_ROOT);
      if (errors.some(holdsCompilerObject)) withObjects.push(name);
    }
    // The error of the plugin is read from plain fields: no case hands out a node.
    expect(withObjects).toEqual([]);
    expect(actual).toEqual(expected);
  });

  it('a duplicate has one position in three hosts', { timeout: SLOW }, () => {
    const { errors } = errorsOf('diag-NEO_DUPLICATE_PROVIDER');
    expect(errors.length).toBe(1);
    expect(errors.some(holdsCompilerObject)).toBe(false);
    // The 0-based (line, character) of the duplicate, taken from the analyzer on the base.
    const expected = { line: 2, character: 87 };

    // CLI: the JSON report is 1-based.
    const [reported] = buildJsonReport(errors, GOLDEN_ROOT).errors;
    expect({ line: reported.line - 1, character: reported.column - 1 }).toEqual(expected);

    // Plugin: `analysisErrors` of the build error holds the plain error, and `loc` is 1-based line, 0-based column.
    const failure: NeoBuildError = buildErrorOf(errors, GOLDEN_ROOT, located(errors[0]).origin.file);
    const [kept] = failure.analysisErrors;
    expect({ line: located(kept).line, character: located(kept).character }).toEqual(expected);
    expect(holdsCompilerObject(kept)).toBe(false);
    expect({ line: failure.loc.line - 1, character: failure.loc.column }).toEqual(expected);

    // Language server: the diagnostic start is the offset of that line and character.
    // The language service plugin reads with the TypeScript of the editor: a file of the test's own `typescript`, not a program of core.
    const caseFile = located(errors[0]).origin.file;
    const sourceFile = ts.createSourceFile(caseFile, readFileSync(caseFile, 'utf8'), ts.ScriptTarget.Latest, true);
    const diagnostic = toTsDiagnostic(ts, errors[0], sourceFile);
    expect(sourceFile.getLineAndCharacterOfPosition(diagnostic.start ?? -1)).toEqual(expected);
  });

  it('a Vite build error holds plain errors', { timeout: SLOW }, async () => {
    const built = async (injections: string): Promise<NeoBuildError> => {
      const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'span-hosts-')));
      trees.push(dir);
      writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify({
        compilerOptions: {
          target: 'ES2022',
          module: 'ESNext',
          moduleResolution: 'bundler',
          strict: true,
          paths: { '@djodjonx/neosyringe': [path.join(REPO_ROOT, 'packages/neosyringe/src').replace(/\\/g, '/')] },
        },
        include: ['**/*.ts'],
      }));
      mkdirSync(path.join(dir, 'src'), { recursive: true });
      writeFileSync(path.join(dir, 'src/container.ts'), [
        "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
        'class A {}',
        'class B {}',
        `export const container = defineBuilderConfig({ name: 'Dup', injections: [${injections}] });`,
        '',
      ].join('\n'));
      try {
        await buildViteAt({ dir, root: dir, cwd: dir, project: path.join(dir, 'tsconfig.json'), entry: 'src/container.ts' });
      } catch (error) {
        // Vite 8 wraps the error of the plugin in `errors`.
        const [first] = (error as { errors?: NeoBuildError[] }).errors ?? [];
        if (first === undefined) throw error;
        return first;
      }
      throw new Error('the build passed with a duplicate registration');
    };

    const one = await built('{ token: A }, { token: A }, { token: B }');
    const two = await built('{ token: A }, { token: A }, { token: B }, { token: B }');
    expect(one.analysisErrors.length).toBe(1);
    expect(two.analysisErrors.length).toBe(2);
    for (const failure of [one, two]) {
      for (const error of failure.analysisErrors) {
        expect(path.basename(located(error).origin.file)).toBe('container.ts');
        expect(located(error).line).toBe(3);
        expect(holdsCompilerObject(error)).toBe(false);
      }
    }
    // The second duplicate sits further right on the same line.
    expect(located(two.analysisErrors[1]).character).toBeGreaterThan(located(two.analysisErrors[0]).character);
  });
});
