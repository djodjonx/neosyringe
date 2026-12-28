import { spawnSync } from 'node:child_process';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildViteAt, errorText, rolldownProject, webpackBuildErrors } from './helpers/bundler-builds';

// Acceptance line -> test: A6 bundlers, A8 corrected. Needs `pnpm build`.

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const cli = path.join(repoRoot, 'packages/cli/dist/index.mjs');
const pluginRequire = createRequire(path.join(repoRoot, 'packages/unplugin/package.json'));

const K = [
  "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';",
  'export interface ILog { name(): string }',
  "export class Log implements ILog { name() { return 'log'; } }",
  "export const app = defineBuilderConfig({ name: 'K', injections: [{ token: useInterface<ILog>(), provider: Log }] });",
  '',
].join('\n');

/** An entry that asks `app` for the interface it imports under the name `token`. No container of its own. */
const entry = (token: string): string => [
  "import { useInterface } from '@djodjonx/neosyringe';",
  `import type { ${token} } from './k';`,
  "import { app } from './k';",
  `export const value = app.resolve(useInterface<${token}>()).name();`,
  '',
].join('\n');

const filesOf = (token: string): Record<string, string> => ({ 'k.ts': K, 'app.ts': entry(token) });

const projects: string[] = [];
afterEach(() => {
  for (const root of projects.splice(0)) rmSync(root, { recursive: true, force: true });
});

/** The two files and their tsconfig on disk. */
function project(token: string): string {
  const root = rolldownProject(filesOf(token));
  projects.push(root);
  return root;
}

interface Checked {
  status: number | null;
  errors: Array<{ file: string; line: number; column: number; code: string; message: string; hint?: string }>;
}

function check(root: string): Checked {
  const ran = spawnSync(process.execPath, [cli, '--json'], { cwd: root, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
  return { status: ran.status, errors: (JSON.parse(ran.stdout) as { errors: Checked['errors'] }).errors };
}

const vite = (root: string) => buildViteAt({ dir: root, root, cwd: root, project: `${root}/tsconfig.json`, entry: 'app.ts' });

/** The text of the failure of a build, `''` when it built. */
async function failureOf(build: () => Promise<unknown>): Promise<string> {
  try {
    await build();
    return '';
  } catch (error) {
    return errorText(error);
  }
}

async function esbuildFailure(root: string): Promise<string> {
  const { build } = pluginRequire('esbuild') as { build: (options: object) => Promise<unknown> };
  const { neoSyringePlugin } = pluginRequire('./dist/index.cjs') as { neoSyringePlugin: { esbuild: (options: object) => object } };
  return failureOf(() => build({
    absWorkingDir: root,
    entryPoints: [path.join(root, 'app.ts')],
    bundle: true,
    write: false,
    format: 'esm',
    logLevel: 'silent',
    tsconfig: path.join(root, 'tsconfig.json'),
    plugins: [neoSyringePlugin.esbuild({ project: path.join(root, 'tsconfig.json') })],
  }));
}

/** Rollup has no root of its own: the plugin reads the working directory, which is the project in a real build. */
async function rollupFailure(root: string): Promise<string> {
  const { rollup } = pluginRequire('rollup') as { rollup: (options: object) => Promise<{ close(): Promise<void> }> };
  const { neoSyringePlugin } = pluginRequire('./dist/index.cjs') as { neoSyringePlugin: { rollup: (options: object) => object } };
  const previous = process.cwd();
  process.chdir(root);
  try {
    return await failureOf(async () => {
      const bundle = await rollup({
        input: path.join(root, 'app.ts'),
        plugins: [neoSyringePlugin.rollup({ project: path.join(root, 'tsconfig.json') })],
        onwarn() {},
      });
      await bundle.close();
    });
  } finally {
    process.chdir(previous);
    vi.unstubAllEnvs();
  }
}

describe('a token call over a broken import, end to end', () => {
  beforeAll(() => {
    expect(existsSync(cli), 'run pnpm build').toBe(true);
  });

  it('bundlers', async () => {
    const root = project('ILogg');
    const checked = check(root);
    expect(checked.errors.map((error) => error.message)).toEqual([
      expect.stringMatching(/^NEO_TOKEN_UNSUPPORTED: unresolved-import "ILogg" at app\.ts:2:15\. /),
    ]);
    const [error] = checked.errors;
    const block = `app.ts:2:15 error NEO_TOKEN_UNSUPPORTED\n${error!.message}\nFix: ${error!.hint}`;

    const failures = {
      vite: await failureOf(() => vite(root)),
      esbuild: await esbuildFailure(root),
      webpack: await webpackBuildErrors(filesOf('ILogg')),
      rollup: await rollupFailure(root),
    };

    // webpack indents the lines of a module error.
    for (const [bundler, text] of Object.entries(failures)) expect(text.replace(/^ +/gm, ''), bundler).toContain(block);
  }, 180_000);

  it('corrected', async () => {
    const root = project('ILogg');
    expect(check(root).status).toBe(1);
    expect(await failureOf(() => vite(root))).toContain('unresolved-import "ILogg"');

    writeFileSync(path.join(root, 'app.ts'), entry('ILog'));

    expect(check(root)).toEqual({ status: 0, errors: [] });
    const { code } = await vite(root);
    const built = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`) as { value: string };
    expect(built.value).toBe('log');
  }, 180_000);
});
