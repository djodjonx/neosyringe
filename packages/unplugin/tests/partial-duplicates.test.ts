import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { afterEach, describe, expect, it } from 'vitest';
import { fixHintOfError, type AnalysisError } from '@djodjonx/neosyringe-core/analyzer';
import { neoSyringePlugin } from '../src/index';
import { NEO, removeProjects, writeProject } from '../../core/tests/helpers/unresolvedProject';

// #578, A8 and A17: the check and the build give the same errors. Needs `pnpm build`.

const cli = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../cli/dist/index.mjs');

afterEach(removeProjects);

interface Place { code: string | undefined; file: string; line: number; fix: string | undefined }

/** What the command line reports. */
function checked(root: string): Place[] {
  const ran = spawnSync(process.execPath, [cli, '--json'], { cwd: root, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
  const report = JSON.parse(ran.stdout) as { errors: Array<{ code?: string; file: string; line: number; hint?: string }> };
  return report.errors.map(({ code, file, line, hint }) => ({ code, file, line, fix: hint }));
}

/** The errors a Vite build of the plugin stops the transform of `name` with. An error with no list is one with no place. */
function viteErrors(root: string, name: string): Place[] {
  const plugin = neoSyringePlugin.vite({ project: `${root}/tsconfig.json` });
  const context = { meta: { watchMode: true }, addWatchFile: () => {} };
  const hook = (hookName: string, args: unknown[]): unknown => {
    const found: unknown = Reflect.get(plugin, hookName);
    return typeof found === 'function' ? Reflect.apply(found, context, args) : undefined;
  };
  const file = `${root}/${name}`;
  try {
    hook('buildStart', [{}]);
    hook('transform', [readFileSync(file, 'utf8'), file]);
    return [];
  } catch (error) {
    const found = (error as { analysisErrors?: AnalysisError[] }).analysisErrors;
    if (found === undefined) return [{ code: undefined, file: '', line: 0, fix: String(error) }];
    return found.map((item) => ({
      code: item.code,
      file: path.relative(root, item.origin.file).replace(/\\/g, '/'),
      line: item.line + 1,
      fix: fixHintOfError(item),
    }));
  } finally {
    hook('closeWatcher', []);
  }
}

/** The file and line of each error an esbuild build of `name` fails with. */
async function esbuildPlaces(root: string, name: string): Promise<Array<{ file: string; line: number }>> {
  try {
    await esbuild.build({
      entryPoints: [`${root}/${name}`],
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
    return found.map(({ location }) => ({ file: location?.file ?? '', line: location?.line ?? 0 }));
  }
}

const partialFile = (body: string): string => `${NEO}export class A {}\n${body}`;
const container = (imports: string, config: string): string => [NEO.trimEnd(), imports, `export const App = defineBuilderConfig(${config});`, ''].join('\n');

describe('duplicates between partials in a build', () => {
  it('matches check', async () => {
    const projects: Array<Record<string, string>> = [
      {
        'src/partials.ts': partialFile(
          'export const p1 = definePartialConfig({ injections: [{ token: A }] });\nexport const p2 = definePartialConfig({ injections: [{ token: A }] });\n',
        ),
        'src/container.ts': container("import { p1, p2 } from './partials.js';", '{ extends: [p1, p2], injections: [] }'),
      },
      {
        'src/partials.ts': partialFile('export const p = definePartialConfig({ injections: [{ token: A }] });\n'),
        'src/parent.ts': container("import { A } from './partials.js';", '{ injections: [{ token: A }] }').replace('const App', 'const k'),
        'src/container.ts': container(
          "import { p } from './partials.js';\nimport { k } from './parent.js';",
          '{ useContainer: k, extends: [p], injections: [] }',
        ),
      },
    ];
    const expected = [
      [{ code: 'NEO_DUPLICATE_PROVIDER', file: 'src/partials.ts', line: 4, fix: "Keep one declaration of 'A': remove the duplicate." }],
      [{
        code: 'NEO_DUPLICATE_PROVIDER',
        file: 'src/partials.ts',
        line: 3,
        fix: "Remove the duplicate registration of 'A', or add scoped: true to override the token of the parent.",
      }],
    ];

    const got = [];
    for (const files of projects) {
      const root = writeProject(files);
      got.push({ check: checked(root), vite: viteErrors(root, 'src/container.ts'), esbuild: await esbuildPlaces(root, 'src/container.ts') });
    }

    expect(got).toEqual(expected.map((places) => ({
      check: places,
      vite: places,
      esbuild: places.map(({ file, line }) => ({ file, line })),
    })));
  }, 120_000);

  it('other file pair', () => {
    const root = writeProject({
      'src/y.ts': `${NEO}export class A {}
const p1 = definePartialConfig({ injections: [{ token: A }] });
export const p2 = definePartialConfig({ injections: [{ token: A }] });
export const y = defineBuilderConfig({ name: 'Y', extends: [p1, p2], injections: [] });
`,
      'src/x.ts': `${NEO}import { p2 } from './y.js';
export const x = defineBuilderConfig({ name: 'X', extends: [p2], injections: [] });
`,
    });
    const duplicate = { code: 'NEO_DUPLICATE_PROVIDER', file: 'src/y.ts', line: 4, fix: "Keep one declaration of 'A': remove the duplicate." };

    expect({ check: checked(root), x: viteErrors(root, 'src/x.ts'), y: viteErrors(root, 'src/y.ts') }).toEqual({
      check: [duplicate],
      x: [],
      y: [duplicate],
    });
  }, 60_000);
});
