import path from 'node:path';
import { rolldown } from 'rolldown';
import { rollup } from 'rollup';
import { build } from 'vite';
import { afterEach, describe, expect, it } from 'vitest';
import { neoSyringePlugin } from '../src/index';
import { containerFile, NEO, removeProjects, writeProject } from '../../core/tests/helpers/unresolvedProject';

// The header of a build error of Vite and of Rolldown names the file of the line it gives (#641). Real builds: the bundler
// is what writes the id of the module it transforms over the one of the error.

afterEach(removeProjects);

const EXTERNAL = ['@djodjonx/neosyringe'];
const A = '{ token: A }';

const partial = (name: string, registrations: readonly string[] = [A]): string => [
  NEO.trimEnd(),
  `import { A } from './a.js';`,
  `export const ${name} = definePartialConfig({`,
  '  injections: [',
  ...registrations.map((registration) => `    ${registration},`),
  '  ],',
  '});',
  '',
].join('\n');

const entry = (name: string): string => containerFile(
  [`import { p1 } from './p1.js';`, `import { p2 } from './p2.js';`],
  [],
  name,
).replace('  injections: [', '  extends: [p1, p2],\n  injections: [');

/** `p1` and `p2` both register `A`: the second one is refused, in `src/p2.ts`. */
const BETWEEN = {
  'src/a.ts': 'export class A {}\n',
  'src/p1.ts': partial('p1'),
  'src/p2.ts': partial('p2'),
  'src/main.ts': entry('App'),
};

/** `p2` registers `A` twice on its own. */
const INSIDE = { ...BETWEEN, 'src/p1.ts': partial('p1', []), 'src/p2.ts': partial('p2', [A, A]) };

/** `file:line:column` of the refused registration, the last `token: A` of `src/p2.ts`, with the column of a bundler. */
function refusedAt(root: string, files: Readonly<Record<string, string>>): string {
  const before = files['src/p2.ts']!.slice(0, files['src/p2.ts']!.lastIndexOf('token: A')).split('\n');
  return `${root}/src/p2.ts:${before.length}:${before.at(-1)!.length}`;
}

/** What a failed build throws, its paths written with `/`. */
async function failureOf(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
  } catch (error) {
    return String((error as Error).message).replace(/\\/g, '/');
  }
  throw new Error('the build did not fail');
}

/** The header of each error of the plugin: what follows `[plugin ...]`. */
const headersOf = (message: string): string[] =>
  [...message.matchAll(/\[plugin neosyringe-plugin\] (\S+)/g)].map((match) => match[1]!);

function viteFailure(root: string, inputs: readonly string[] = ['src/main.ts']): Promise<string> {
  return failureOf(() => build({
    root,
    configFile: false,
    logLevel: 'silent',
    plugins: [neoSyringePlugin.vite({ project: `${root}/tsconfig.json` })],
    build: { write: false, rolldownOptions: { input: inputs.map((input) => path.join(root, input)), external: EXTERNAL } },
  }));
}

describe('the header of a build error', () => {
  it('vite build names the second partial', async () => {
    const root = writeProject(BETWEEN);

    const message = await viteFailure(root);

    expect(headersOf(message)).toEqual([refusedAt(root, BETWEEN)]);
    expect(message).not.toContain('src/main.ts');
  });

  it('vite build names a partial with its own error', async () => {
    const root = writeProject(INSIDE);

    const message = await viteFailure(root);

    expect(headersOf(message)).toEqual([refusedAt(root, INSIDE)]);
    expect(message).not.toContain('src/main.ts');
  });

  it('vite build names the partial for a refused module', async () => {
    const files = { ...BETWEEN, 'src/other.ts': entry('Other') };
    const root = writeProject(files);

    const message = await viteFailure(root, ['src/main.ts', 'src/other.ts']);

    expect(message).toContain('refused by errors of src/p2.ts');
    expect(headersOf(message)).toEqual([refusedAt(root, files), refusedAt(root, files)]);
  });

  it('rolldown moves the header, rollup keeps id', async () => {
    const root = writeProject(BETWEEN);
    const project = `${root}/tsconfig.json`;
    const input = path.join(root, 'src/main.ts');

    const header = await failureOf(async () => {
      const bundle = await rolldown({ input, external: EXTERNAL, plugins: [neoSyringePlugin.rolldown({ project })] });
      await bundle.generate();
    });
    const kept: unknown = await rollup({ input, external: EXTERNAL, plugins: [neoSyringePlugin.rollup({ project })] })
      .then(() => undefined, (error: unknown) => error);

    expect(headersOf(header)).toEqual([refusedAt(root, BETWEEN)]);
    const found = kept as { id: string; loc: { file: string } };
    expect([found.id, found.loc.file].map((file) => file.replace(/\\/g, '/'))).toEqual([`${root}/src/main.ts`, `${root}/src/p2.ts`]);
  });
});
