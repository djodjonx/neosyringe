import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import ts from 'typescript';

const pluginRequire = createRequire(path.join(process.cwd(), 'packages/unplugin/package.json'));
const USE_SITES = 20;
const fixturePath = path.join(process.cwd(), 'tests/e2e/fixtures/g04-usesites.expected.js');

interface RollupChunk {
  code?: string;
}

interface RollupBundle {
  generate: (options: { format: 'es' }) => Promise<{ output: RollupChunk[] }>;
  close: () => Promise<void>;
}

interface RollupPlugin {
  name?: string;
}

const loaded = pluginRequire('./dist/index.cjs') as {
  neoSyringePlugin: { rollup: (options: { project: string }) => RollupPlugin };
};
const rollup = pluginRequire('rollup') as {
  rollup: (options: { input: string; external: RegExp[]; plugins: object[]; onwarn: () => void }) => Promise<RollupBundle>;
};

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function writeProject(): { dir: string; project: string } {
  const dir = mkdtempSync(path.join(tmpdir(), 'g04-usesites-'));
  dirs.push(dir);
  const syringe = path.join(process.cwd(), 'packages/neosyringe').replace(/\\/g, '/');
  const write = (name: string, text: string): void => {
    const full = path.join(dir, name);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, text);
  };
  write('box.ts', 'export interface IBox { id(): number }\nexport class Box implements IBox { id(): number { return 1; } }\n');
  write('container.ts', [
    "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';",
    "import { Box, type IBox } from './box';",
    'export const container = defineBuilderConfig({ injections: [{ token: useInterface<IBox>(), provider: Box }] });',
    '',
  ].join('\n'));
  for (let i = 0; i < USE_SITES; i += 1) {
    write(`u/u${i}.ts`, [
      "import { useInterface } from '@djodjonx/neosyringe';",
      "import { container } from '../container';",
      "import type { IBox } from '../box';",
      `export const v${i} = () => container.resolve(useInterface<IBox>()).id();`,
      '',
    ].join('\n'));
  }
  const reexports = Array.from({ length: USE_SITES }, (_, i) => `export { v${i} } from './u/u${i}';`);
  write('main.ts', `export { container } from './container';\n${reexports.join('\n')}\n`);
  write('tsconfig.json', JSON.stringify({
    compilerOptions: {
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'bundler',
      strict: true,
      baseUrl: '.',
      paths: { '@djodjonx/neosyringe': [syringe] },
    },
    include: ['**/*.ts'],
  }));
  return { dir, project: path.join(dir, 'tsconfig.json') };
}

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

function normalize(text: string, dir: string): string {
  return text.split(dir).join('<dir>');
}

async function bundleText(plugin: RollupPlugin, dir: string): Promise<string> {
  const built = await rollup.rollup({
    input: path.join(dir, 'main.ts'),
    external: [/^@djodjonx/],
    plugins: [plugin, stripPlugin()],
    onwarn() {},
  });
  try {
    const generated = await built.generate({ format: 'es' });
    return generated.output.map((chunk) => chunk.code ?? '').join('\n');
  } finally {
    await built.close();
  }
}

describe('G04 use-site bundle', () => {
  it('G04 a 20-use-site build is byte-identical to the bundle of 49017944', async () => {
    const { dir, project } = writeProject();
    const previous = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const plugin = loaded.neoSyringePlugin.rollup({ project });
      const first = normalize(await bundleText(plugin, dir), dir);
      const second = normalize(await bundleText(plugin, dir), dir);
      expect(first).toBe(readFileSync(fixturePath, 'utf8'));
      expect(second).toBe(first);
    } finally {
      if (previous === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = previous;
    }
  }, 120_000);
});
