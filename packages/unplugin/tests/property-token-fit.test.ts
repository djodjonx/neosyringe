import { afterEach, describe, expect, it } from 'vitest';
import * as esbuild from 'esbuild';
import { neoSyringePlugin } from '../src/index';
import { removeProjects, writeProject } from '../../core/tests/helpers/unresolvedProject';

// #580, A1: the bundler build refuses a property token that does not fit its parameter. Needs `pnpm build`.

afterEach(removeProjects);

/** The text and line of each error an esbuild build of the container fails with. */
async function buildErrors(root: string): Promise<Array<{ line: number; text: string }>> {
  try {
    await esbuild.build({
      entryPoints: [`${root}/src/container.ts`],
      absWorkingDir: root,
      bundle: true,
      write: false,
      format: 'esm',
      logLevel: 'silent',
      external: ['@djodjonx/neosyringe'],
      plugins: [neoSyringePlugin.esbuild({ project: `${root}/tsconfig.json` })],
    });
    return [];
  } catch (error) {
    const found = (error as esbuild.BuildFailure).errors;
    if (found === undefined) throw error;
    return found.map(({ location, text }) => ({ line: location?.line ?? 0, text }));
  }
}

describe('a property token in a bundler build', () => {
  it('the build refuses text for number', async () => {
    const root = writeProject({
      'src/container.ts': [
        "import { defineBuilderConfig, useProperty } from '@djodjonx/neosyringe';",
        'class Pricing { constructor(public rate: number) {} }',
        'export const app = defineBuilderConfig({',
        "  injections: [{ token: useProperty<string>(Pricing, 'rate'), useValue: '0.2' }],",
        '});',
        '',
      ].join('\n'),
    });

    const errors = await buildErrors(root);

    expect(errors).toEqual([
      {
        line: 4,
        text: expect.stringContaining("useProperty<string>(Pricing, 'rate') does not fit parameter 'rate' of 'Pricing', which is 'number'."),
      },
    ]);
  }, 60_000);
});
