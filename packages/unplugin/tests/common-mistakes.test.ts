import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { neoSyringePlugin } from '../src/index';
import {
  aliasTarget,
  duplicateContainer,
  factoryEntry,
  lineColumn,
  otherInstantiation,
  sameNameOtherFile,
  undeclared,
  unexportedName,
  type Mistake,
} from '../../core/tests/helpers/commonMistakes';
import { containerFile, removeProjects, writeProject } from '../../core/tests/helpers/unresolvedProject';
import { IMPORT_MARKER, VueProject } from './helpers/vue-project';

// Acceptance lines of #588 through a Vite build of the plugin.

afterEach(removeProjects);

interface Found {
  message: string;
  origin: { start: number };
  context?: { reason?: string };
}

/** What a Vite build of the plugin stops the transform of each file with: the errors, and the text it prints. */
function buildFailures(root: string, files: readonly string[]): { text: string; errors: Found[] } {
  const plugin = neoSyringePlugin.vite({ project: `${root}/tsconfig.json` });
  const context = { meta: { watchMode: true }, addWatchFile: () => {} };
  const hook = (name: string, args: unknown[]): unknown => {
    const found: unknown = Reflect.get(plugin, name);
    return typeof found === 'function' ? Reflect.apply(found, context, args) : undefined;
  };
  let text = '';
  const errors: Found[] = [];
  try {
    hook('buildStart', [{}]);
    for (const name of files) {
      const file = `${root}/${name}`;
      try {
        hook('transform', [readFileSync(file, 'utf8'), file]);
      } catch (error) {
        const found = (error as { analysisErrors?: Found[] }).analysisErrors;
        if (found === undefined) throw error;
        errors.push(...[...found].sort((left, right) => left.origin.start - right.origin.start));
        text += (error as Error).message;
      }
    }
    // A call of the container is checked once every file is known.
    try {
      hook('buildEnd', []);
    } catch (error) {
      const found = (error as { analysisErrors?: Found[] }).analysisErrors;
      if (found === undefined) throw error;
      errors.push(...found);
      text += (error as Error).message;
    }
  } finally {
    hook('closeWatcher', []);
  }
  return { text, errors };
}

/** Builds the files of the errors, and compares each message, origin and fix. */
function expectBuild({ files, errors }: Mistake): Found[] {
  const failed = buildFailures(writeProject(files), [...new Set(errors.map((error) => error.file))]);
  expect(failed.errors.map((error) => [error.origin.start, error.message])).toEqual(errors.map((error) => [error.start, error.message]));
  for (const error of errors) {
    const { line, column } = lineColumn(files[error.file]!, error.start);
    expect(failed.text).toContain(`${error.file}:${line}:${column} `);
    expect(failed.text).toContain(error.fix);
    if (error.chain !== undefined) expect(failed.text).toContain(`Dependency chain: ${error.chain}\n`);
  }
  return failed.errors;
}

const reasons = (errors: readonly Found[]): (string | undefined)[] => errors.map((error) => error.context?.reason);

describe('the common mistakes in a build', () => {
  it('A1 build', async () => {
    expect(reasons(expectBuild(undeclared()))).toEqual(['undeclared-name', 'undeclared-name', 'undeclared-name']);

    // A component that declares such a container is left as written, as before.
    const project = new VueProject();
    try {
      const vite = await project.vite('serve');
      const declaration = containerFile([], ['{ token: Nope }', '{ token: Known, provider: Missing }']);
      const source = ['<script setup lang="ts">', IMPORT_MARKER, 'class Known {}', declaration.slice(declaration.indexOf('export const')), '</script>', ''].join('\n');

      expect(project.transform(vite, source)?.code ?? source).toBe(source);
    } finally {
      await project.release();
    }
  }, 60_000);

  it('A2 build', () => {
    expect(reasons(expectBuild(unexportedName()))).toEqual(['undeclared-name']);
  }, 60_000);

  it('A3 build', () => {
    expectBuild(otherInstantiation({ resolve: false }));
    expectBuild(otherInstantiation({ parameter: false }));
  }, 60_000);

  it('A4 build', () => {
    expectBuild(sameNameOtherFile({ resolve: false }));
    expectBuild(sameNameOtherFile({ parameter: false }));
  }, 60_000);

  it('A5 build', () => {
    expectBuild(duplicateContainer());
  }, 60_000);

  it('factory label build', () => {
    expectBuild(factoryEntry());
  }, 60_000);

  it('alias label build', () => {
    expectBuild(aliasTarget());
  }, 60_000);
});
