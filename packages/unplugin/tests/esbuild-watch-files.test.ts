import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import * as esbuild from 'esbuild';
import { neoSyringePlugin } from '../src/index';

/**
 * The adapter of `unplugin` must hand esbuild one list of watch files per module. One list shared by the whole build, returned
 * whole by every `onLoad`, makes the sum of the lists grow as (n + 1)^2 for n modules.
 */

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const neosyringeTypes = path.join(repoRoot, 'packages/neosyringe/dist/index.d.mts');
const runtime = path.join(repoRoot, 'packages/neosyringe/dist/index.mjs');
const scratch: string[] = [];

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** n classes in n files and one container that registers all of them. */
function project(n: number): { root: string; entry: string } {
  const root = mkdtempSync(path.join(tmpdir(), 'neosyringe-watch-files-'));
  scratch.push(root);
  const src = path.join(root, 'src');
  mkdirSync(src, { recursive: true });
  writeFileSync(
    path.join(root, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        target: 'ES2022',
        module: 'ESNext',
        moduleResolution: 'Bundler',
        strict: true,
        skipLibCheck: true,
        types: [],
        noEmit: true,
        paths: { '@djodjonx/neosyringe': [neosyringeTypes] },
      },
      include: ['src'],
    }),
  );
  const imports: string[] = [];
  const tokens: string[] = [];
  for (let i = 0; i < n; i += 1) {
    writeFileSync(path.join(src, `dep${i}.ts`), `export class Dep${i} { constructor() {} }\n`);
    imports.push(`import { Dep${i} } from './dep${i}';`);
    tokens.push(`{ token: Dep${i} }`);
  }
  const entry = path.join(src, 'app.ts');
  writeFileSync(
    entry,
    [
      "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
      ...imports,
      `export const container = defineBuilderConfig({ injections: [${tokens.join(', ')}] });`,
      '',
    ].join('\n'),
  );
  return { root, entry };
}

/** A real esbuild build; every `onLoad` result of the plugin is copied the moment it is returned. */
async function watchFilesOfBuild(root: string, entry: string): Promise<string[][]> {
  const lists: string[][] = [];
  const real = neoSyringePlugin.esbuild({ project: path.join(root, 'tsconfig.json') });
  const recorder: esbuild.Plugin = {
    name: 'watch-files-recorder',
    async setup(build) {
      await real.setup({
        ...build,
        initialOptions: build.initialOptions,
        esbuild: build.esbuild,
        resolve: build.resolve.bind(build),
        onStart: build.onStart.bind(build),
        onEnd: build.onEnd.bind(build),
        onResolve: build.onResolve.bind(build),
        onDispose: build.onDispose.bind(build),
        onLoad(options, callback) {
          build.onLoad(options, async (args) => {
            const result = await callback(args);
            if (result != null) lists.push([...(result.watchFiles ?? [])]);
            return result;
          });
        },
      });
    },
  };
  await esbuild.build({
    absWorkingDir: root,
    entryPoints: [entry],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    minify: false,
    logLevel: 'silent',
    alias: { '@djodjonx/neosyringe': runtime },
    plugins: [recorder],
  });
  return lists;
}

function sum(lists: string[][]): number {
  return lists.reduce((total, list) => total + list.length, 0);
}

describe('esbuild onLoad watchFiles', () => {
  it('esbuild onLoad watchFiles stay linear in the number of modules', async () => {
    const builds: { n: number; lists: string[][] }[] = [];
    for (const n of [1, 50]) {
      const { root, entry } = project(n);
      builds.push({ n, lists: await watchFilesOfBuild(root, entry) });
    }
    for (const { n, lists } of builds) {
      // every module (the entry and the n classes) went through the plugin
      expect(lists.length).toBe(n + 1);
      for (const list of lists) expect(new Set(list).size).toBe(list.length);
      expect(sum(lists)).toBeLessThanOrEqual(4 * (n + 1));
    }
    // a module that adds no watch file adds none: the class files hold no container
    for (const { n, lists } of builds) {
      expect(lists.filter((list) => list.length === 0).length).toBeGreaterThanOrEqual(n);
    }
  }, 60_000);

  it('unplugin dependency range is ^3.7.0', () => {
    const manifest = JSON.parse(readFileSync(path.join(repoRoot, 'packages/unplugin/package.json'), 'utf8')) as {
      dependencies: Record<string, string>;
    };
    expect(manifest.dependencies.unplugin).toBe('^3.7.0');
  });
});
