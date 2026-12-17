import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * A Rollup build through the real plugin and the real `@rollup/plugin-typescript` or `rollup-plugin-esbuild`.
 * Loads `packages/unplugin/dist`. Model: t86-package-version.test.ts.
 */

const pluginRequire = createRequire(path.join(process.cwd(), 'packages/unplugin/package.json'));
const loaded = pluginRequire('./dist/index.cjs') as {
  neoSyringePlugin: { rollup: (options: { project: string }) => object };
};
const rollupModule = pluginRequire('rollup') as {
  rollup: (options: { input: string; external: RegExp[]; plugins: object[]; onwarn: () => void }) => Promise<{
    generate: (options: { format: string }) => Promise<{ output: { code: string }[] }>;
    close: () => Promise<void>;
  }>;
};
const typescript = (pluginRequire('@rollup/plugin-typescript') as { default: (options: object) => object }).default;
const esbuild = (pluginRequire('rollup-plugin-esbuild') as { default: (options?: object) => object }).default;

const dirs: string[] = [];
const TEST_TIMEOUT = 60_000;

const MESSAGE =
  'NEO_BUNDLER_UNSUPPORTED: @rollup/plugin-typescript compiles TypeScript before NeoSyringe can read it. Replace it with rollup-plugin-esbuild: plugins: [neoSyringePlugin.rollup(), esbuild()].';

const MAIN = `import { defineBuilderConfig } from '@djodjonx/neosyringe';
class Greeter { greet(): string { return 'hello'; } }
export const container = defineBuilderConfig({ name: 'RollupTs', injections: [{ token: Greeter }] });
console.log('ANSWER', container.resolve(Greeter).greet());
`;

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function project(): { dir: string; input: string; tsconfig: string } {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-rollup-ts-e2e-')));
  dirs.push(dir);
  const syringe = path.join(process.cwd(), 'packages/neosyringe').replace(/\\/g, '/');
  const tsconfig = path.join(dir, 'tsconfig.json');
  mkdirSync(path.join(dir, 'src'), { recursive: true });
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'rollup-ts-e2e', private: true, type: 'module' }));
  writeFileSync(tsconfig, JSON.stringify({
    compilerOptions: {
      target: 'ES2022', module: 'ESNext', moduleResolution: 'bundler', strict: true, skipLibCheck: true, types: [],
      baseUrl: '.', paths: { '@djodjonx/neosyringe': [`${syringe}/src/index.ts`] },
    },
    include: ['src'],
  }));
  const input = path.join(dir, 'src/main.ts');
  writeFileSync(input, MAIN);
  return { dir, input, tsconfig };
}

async function build(plugins: object[], input: string): Promise<string> {
  const bundle = await rollupModule.rollup({ input, external: [/^@djodjonx\//], plugins, onwarn: () => {} });
  try {
    return (await bundle.generate({ format: 'es' })).output[0]?.code ?? '';
  } finally {
    await bundle.close();
  }
}

async function messageOf(plugins: object[], input: string): Promise<string> {
  try {
    await build(plugins, input);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return '';
}

describe('rollup with @rollup/plugin-typescript', () => {
  it('typescript plugin first is refused with NEO_BUNDLER_UNSUPPORTED', async () => {
    const { input, tsconfig } = project();
    const message = await messageOf([typescript({ tsconfig }), loaded.neoSyringePlugin.rollup({ project: tsconfig })], input);
    expect(message.startsWith('NEO_BUNDLER_UNSUPPORTED')).toBe(true);
    expect(message).toContain(MESSAGE);
  }, TEST_TIMEOUT);

  it('typescript plugin last is refused with NEO_BUNDLER_UNSUPPORTED', async () => {
    const { input, tsconfig } = project();
    const message = await messageOf([loaded.neoSyringePlugin.rollup({ project: tsconfig }), typescript({ tsconfig })], input);
    expect(message.startsWith('NEO_BUNDLER_UNSUPPORTED')).toBe(true);
    expect(message).toContain(MESSAGE);
  }, TEST_TIMEOUT);

  it('the refusal holds no analysis error in either order', async () => {
    const { input, tsconfig } = project();
    for (const order of ['first', 'last']) {
      const neo = loaded.neoSyringePlugin.rollup({ project: tsconfig });
      const plugins = order === 'first' ? [typescript({ tsconfig }), neo] : [neo, typescript({ tsconfig })];
      const message = await messageOf(plugins, input);
      expect(message, order).toContain('NEO_BUNDLER_UNSUPPORTED');
      for (const text of ['useInterface() must have', 'NEO_UNKNOWN_CONTAINER', "Expected ','"]) {
        expect(message, `${order}: ${text}`).not.toContain(text);
      }
    }
  }, TEST_TIMEOUT);

  // The one test allowed green on 068f066: it guards the guard against a name match too wide (`startsWith('typescript')`).
  it('typescript-paths plugin is not refused and the bundle prints the answer', async () => {
    const { input, tsconfig } = project();
    const code = await build([loaded.neoSyringePlugin.rollup({ project: tsconfig }), esbuild(), { name: 'typescript-paths' }], input);
    expect(code, 'the generated container is in the bundle').toContain('Service not found or token not registered');
    expect(code).toContain('ANSWER');
  }, TEST_TIMEOUT);
});
