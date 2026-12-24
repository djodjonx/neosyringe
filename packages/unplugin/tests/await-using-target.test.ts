import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { afterEach, describe, expect, it } from 'vitest';
import { neoSyringePlugin } from '../src/index';

/**
 * #474: the Cleaning up page names the Node that runs `await using` as it is, and the compile target an older Node needs.
 * The example is built with and without that target and run by the Node of the test: CI runs this folder on 22, 24 and 26.
 */

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const example = path.join(repoRoot, 'examples/new-api/disposal.ts');
const neosyringeTypes = path.join(repoRoot, 'packages/neosyringe/dist/index.d.mts');
const runtime = path.join(repoRoot, 'packages/neosyringe/dist/index.mjs');
const scratch: string[] = [];

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** The example bundled by esbuild, for `target` when there is one, with an entry that prints what `await using` closed. */
async function bundle(target: string | undefined): Promise<string> {
  const root = mkdtempSync(path.join(tmpdir(), 'neosyringe-await-using-'));
  scratch.push(root);
  mkdirSync(path.join(root, 'src'));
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
  copyFileSync(example, path.join(root, 'src/disposal.ts'));
  writeFileSync(path.join(root, 'src/main.ts'), "import { run } from './disposal';\nconsole.log(JSON.stringify((await run()).afterUsing));\n");
  const outfile = path.join(root, 'main.mjs');
  await esbuild.build({
    absWorkingDir: root,
    entryPoints: ['src/main.ts'],
    bundle: true,
    format: 'esm',
    platform: 'node',
    outfile,
    logLevel: 'silent',
    alias: { '@djodjonx/neosyringe': runtime },
    plugins: [neoSyringePlugin.esbuild({ project: path.join(root, 'tsconfig.json') })],
    ...(target === undefined ? {} : { target }),
  });
  return outfile;
}

function runNode(file: string): { status: number | null; stdout: string; stderr: string } {
  const ran = spawnSync(process.execPath, [file], { encoding: 'utf8' });
  return { status: ran.status, stdout: ran.stdout, stderr: ran.stderr };
}

describe('await using and the compile target', () => {
  it('the disposal example needs a compile target below the Node the page names', async () => {
    const page = readFileSync(path.join(repoRoot, 'docs/guide/disposable.md'), 'utf8');
    const native = /`await using` runs as it is from Node (\d+)/.exec(page)?.[1];
    const target = /`target: '(node\d+)'`/.exec(page)?.[1];
    expect(native, 'the page names the Node that runs `await using` as it is').toBeDefined();
    expect(target, 'the page names the compile target of an older Node').toBeDefined();
    expect(Number(target?.slice('node'.length))).toBeLessThan(Number(native));

    const plain = await bundle(undefined);
    expect(readFileSync(plain, 'utf8'), 'with no target the statement stays').toContain('await using');
    const ran = runNode(plain);
    if (Number(process.versions.node.split('.')[0]) < Number(native)) {
      expect(ran.status, `Node ${process.versions.node}`).not.toBe(0);
      expect(ran.stderr).toContain('SyntaxError');
    } else {
      expect(ran.status, ran.stderr).toBe(0);
      expect(JSON.parse(ran.stdout)).toEqual(['repo', 'connection']);
    }

    const lowered = await bundle(target);
    expect(readFileSync(lowered, 'utf8'), `target ${target} compiles the statement down`).not.toContain('await using');
    const ranLowered = runNode(lowered);
    expect(ranLowered.status, ranLowered.stderr).toBe(0);
    expect(JSON.parse(ranLowered.stdout)).toEqual(['repo', 'connection']);
  }, 60_000);
});
