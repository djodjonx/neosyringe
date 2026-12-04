import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import ts from 'typescript';

/**
 * Topic 86: a Rollup build through the real plugin refuses one type taken from two versions of a package.
 * Loads `packages/unplugin/dist` and `packages/core/dist`.
 */

const pluginRequire = createRequire(path.join(process.cwd(), 'packages/unplugin/package.json'));
const loaded = pluginRequire('./dist/index.cjs') as {
  neoSyringePlugin: { rollup: (options: { project: string }) => object };
};
const rollup = pluginRequire('rollup') as {
  rollup: (options: { input: string; external: RegExp[]; plugins: object[]; onwarn: () => void }) => Promise<unknown>;
};

const dirs: string[] = [];
const TEST_TIMEOUT = 30_000;

const V1_DTS = 'export interface Client { query(sql: string): number }\nexport declare class Pool implements Client { constructor(); query(sql: string): number }\n';
const V2_DTS = 'export interface Client { queryV2(sql: string, params: unknown[]): Promise<number> }\n';

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function write(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

/** Rollup parses JavaScript. This turns the plugin output, or the original file, into JavaScript. */
function stripPlugin() {
  return {
    name: 'strip',
    resolveId(source: string, importer: string | undefined): string | null {
      if (!importer || !source.startsWith('.')) return null;
      return `${path.resolve(path.dirname(importer), source)}.ts`;
    },
    transform(code: string, id: string): { code: string; map: null } | null {
      if (!id.endsWith('.ts')) return null;
      return {
        code: ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText,
        map: null,
      };
    },
  };
}

function project(): { dir: string; project: string } {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-t86-e2e-')));
  dirs.push(dir);
  const syringe = path.join(process.cwd(), 'packages/neosyringe').replace(/\\/g, '/');
  write(path.join(dir, 'node_modules/fakelib/package.json'), JSON.stringify({
    name: 'fakelib', version: '1.0.0', main: 'index.js', types: 'index.d.ts',
  }));
  write(path.join(dir, 'node_modules/fakelib/index.d.ts'), V1_DTS);
  write(path.join(dir, 'node_modules/fakelib/index.js'), 'export class Pool { query() { return 1; } }\n');
  const other = path.join(dir, 'node_modules/@scope/otherlib');
  write(path.join(other, 'package.json'), JSON.stringify({
    name: '@scope/otherlib', version: '1.0.0', main: 'index.js', types: 'index.d.ts',
  }));
  write(path.join(other, 'index.d.ts'), "export type { Client as NestedClient } from 'fakelib';\n");
  write(path.join(other, 'index.js'), 'export {};\n');
  write(path.join(other, 'node_modules/fakelib/package.json'), JSON.stringify({
    name: 'fakelib', version: '2.0.0', main: 'index.js', types: 'index.d.ts',
  }));
  write(path.join(other, 'node_modules/fakelib/index.d.ts'), V2_DTS);
  write(path.join(other, 'node_modules/fakelib/index.js'), 'export {};\n');
  write(path.join(dir, 'container.ts'), [
    "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';",
    "import { Pool, type Client } from 'fakelib';",
    "import type { NestedClient } from '@scope/otherlib';",
    'class NeedsV2 { constructor(readonly c: NestedClient) {} run() { return this.c.queryV2(\'x\', []); } }',
    'export const container = defineBuilderConfig({ name: \'A\', injections: [',
    '  { token: useInterface<Client>(), provider: Pool }, { token: NeedsV2 },',
    '] });',
    '',
  ].join('\n'));
  write(path.join(dir, 'tsconfig.json'), JSON.stringify({
    compilerOptions: {
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'bundler',
      strict: true,
      baseUrl: '.',
      paths: { '@djodjonx/neosyringe': [syringe] },
    },
    include: ['container.ts'],
  }));
  return { dir, project: path.join(dir, 'tsconfig.json') };
}

describe('T86 package version', () => {
  it('T86-P6 a Rollup build of two versions rejects with package-version', async () => {
    const { dir, project: tsconfig } = project();
    const plugin = loaded.neoSyringePlugin.rollup({ project: tsconfig });
    await expect(rollup.rollup({
      input: path.join(dir, 'container.ts'),
      external: [/^fakelib/, /^@scope\//, /^@djodjonx/],
      plugins: [plugin, stripPlugin()],
      onwarn() {},
    })).rejects.toThrow(/NEO_TOKEN_BOUNDARY_UNSUPPORTED: package-version fakelib Client 1\.0\.0 <> 2\.0\.0/);
  }, TEST_TIMEOUT);
});
