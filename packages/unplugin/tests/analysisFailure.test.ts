import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import * as esbuild from 'esbuild';
import { neoSyringePlugin } from '../src/index';

/**
 * The build of a file that registers an unresolved token still fails, on that token's code.
 */

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const neosyringeTypes = path.join(repoRoot, 'packages/neosyringe/dist/index.d.mts');
const runtime = path.join(repoRoot, 'packages/neosyringe/dist/index.mjs');
const scratch: string[] = [];

const CONTAINER = `import { defineBuilderConfig } from '@djodjonx/neosyringe';
export class Missing {}
export class Service { constructor(public dep: Missing) {} }
export const container = defineBuilderConfig({ injections: [{ token: Service }] });
`;

const OTHER = `import { defineBuilderConfig } from '@djodjonx/neosyringe';
import { Repo } from './not-written-yet';
export const other = defineBuilderConfig({ injections: [{ token: Repo }] });
`;

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function project(): { root: string; entry: string } {
  const root = mkdtempSync(path.join(tmpdir(), 'neosyringe-plug-f96-'));
  scratch.push(root);
  const src = path.join(root, 'src');
  mkdirSync(src, { recursive: true });
  writeFileSync(path.join(root, 'tsconfig.json'), JSON.stringify({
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
  }));
  writeFileSync(path.join(src, 'container.ts'), CONTAINER);
  const entry = path.join(src, 'other.ts');
  writeFileSync(entry, OTHER);
  return { root, entry };
}

describe('the build still fails on an unresolved token', () => {
  it('the build of other.ts fails on NEO_TOKEN_UNSUPPORTED', async () => {
    const { root, entry } = project();
    let caught: unknown;
    try {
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
        plugins: [neoSyringePlugin.esbuild({ project: path.join(root, 'tsconfig.json') })],
      });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(Error);
    expect(String(caught)).toContain('NEO_TOKEN_UNSUPPORTED');
  });
});
