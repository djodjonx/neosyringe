import { mkdtempSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { backdate, clean, closeWatches, compilerOf, KINDS, syringe, watchBuild, write, type Kind, type Result } from './helpers/bundler-watch';
import { removeTree } from './helpers/remove-tree';

// webpack and Rspack on the built plugin (packages/unplugin/dist): a module refused for a relative import of a file that
// does not exist is built again once that file is created.

const B = 'export class B { b() { return 42; } }\n';
const container = (specifier: string): string => [
  "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
  `import { B } from '${specifier}';`,
  "export const container = defineBuilderConfig({ name: 'App', injections: [{ token: B }] });",
  'export { B };',
  '',
].join('\n');
const APP = "import { B, container } from './container';\nexport const value = container.resolve(B).b();\n";
const CLEAN: Result = { fatal: undefined, errors: [] };

const dirs: string[] = [];
afterEach(async () => {
  await closeWatches();
  for (const dir of dirs.splice(0)) await removeTree(dir);
});

/** The files are dated before the watch: none of them is what starts a later build. */
function project(files: Record<string, string>): string {
  const dir = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'missing-file-')));
  dirs.push(dir);
  write(dir, {
    ...files,
    'tsconfig.json': JSON.stringify({
      compilerOptions: {
        target: 'ES2022', module: 'ESNext', moduleResolution: 'bundler', strict: true, skipLibCheck: true, types: [],
        paths: { '@djodjonx/neosyringe': [syringe], '@/*': ['./*'] },
      },
      include: ['**/*.ts'],
    }),
  });
  backdate(dir);
  return dir;
}

/** The module of a partial keeps its import of the package: the bundler must find it. */
const config = {
  resolve: { extensions: ['.ts', '.js'], extensionAlias: { '.js': ['.ts', '.js'] }, alias: { '@djodjonx/neosyringe': syringe } },
};

function expectUnresolved(result: Result | undefined, specifier: string): void {
  expect(result?.fatal).toBeUndefined();
  expect(result?.errors.map((error) => error.message).join('\n')).toContain(`unresolved-import "${specifier}"`);
}

/** A watch build of a refused container, once it builds no more. */
async function refusedWatch(kind: Kind, dir: string, specifier: string): Promise<ReturnType<typeof watchBuild>> {
  const watch = watchBuild(kind, dir, config);
  expectUnresolved(await watch.first(), specifier);
  await watch.quiet();
  return watch;
}

function valueOf(dir: string): unknown {
  return (createRequire(import.meta.url)(path.join(dir, 'dist/app.cjs')) as { value: unknown }).value;
}

/** The paths a one-shot build asks the bundler to wait for, and the text of its errors. */
function oneShot(kind: Kind, dir: string): Promise<{ missing: string[]; errors: string }> {
  const compiler = compilerOf(kind, dir, config);
  return new Promise((resolve, reject) => {
    compiler.run((error, stats) => {
      if (!stats) return reject(error);
      const missing = [...stats.compilation.missingDependencies];
      const errors = (stats.toJson({ all: false, errors: true }).errors ?? []).map((item) => item.message).join('\n');
      compiler.close(() => resolve({ missing, errors }));
    });
  });
}

for (const kind of KINDS) {
  describe(`${kind}: an import of a file that does not exist`, () => {
    it('creating the missing file once starts a build that succeeds', async () => {
      const dir = project({ 'app.ts': APP, 'container.ts': container('./b') });
      const watch = await refusedWatch(kind, dir, './b');
      expect(await watch.once({ 'b.ts': B }, clean)).toEqual(CLEAN);
      expect(valueOf(dir)).toBe(42);
    }, 60_000);

    it('a save while the file is missing keeps the error, then the creation builds', async () => {
      const dir = project({ 'app.ts': APP, 'container.ts': container('./b') });
      const watch = await refusedWatch(kind, dir, './b');
      expectUnresolved(await watch.once({ 'app.ts': `${APP}// saved\n` }, () => true), './b');
      await watch.quiet();
      expect(await watch.once({ 'b.ts': B }, clean)).toEqual(CLEAN);
      expect(valueOf(dir)).toBe(42);
    }, 60_000);

    it('a partial that imports from a folder that does not exist builds once the file is created', async () => {
      const dir = project({
        'app.ts': "import { container } from './container';\nimport { B } from './parts/services';\nexport const value = container.resolve(B).b();\n",
        'container.ts': [
          "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
          "import { services } from './parts/services';",
          "export const container = defineBuilderConfig({ name: 'App', extends: [services], injections: [] });",
          '',
        ].join('\n'),
        'parts/services.ts': [
          "import { definePartialConfig } from '@djodjonx/neosyringe';",
          "import { B } from '../domain/b';",
          'export const services = definePartialConfig({ injections: [{ token: B }] });',
          'export { B };',
          '',
        ].join('\n'),
      });
      const watch = await refusedWatch(kind, dir, '../domain/b');
      expect(await watch.once({ 'domain/b.ts': B }, clean)).toEqual(CLEAN);
      expect(valueOf(dir)).toBe(42);
    }, 60_000);

    it('an import written with .js builds once the .ts file is created', async () => {
      const dir = project({ 'app.ts': APP, 'container.ts': container('./b.js') });
      const watch = await refusedWatch(kind, dir, './b.js');
      expect(await watch.once({ 'b.ts': B }, clean)).toEqual(CLEAN);
      expect(valueOf(dir)).toBe(42);
    }, 60_000);

    it('a refused build gives the bundler each path the import could be', async () => {
      // One name for each specifier: the paths of one cannot stand for those of another.
      const imports: Record<string, string> = {
        Plain: './plain', Js: './js.js', Jsx: './jsx.jsx', Mjs: './mjs.mjs', Cjs: './cjs.cjs',
        Aliased: '@/aliased', Packaged: 'not-installed',
      };
      const dir = project({
        'app.ts': "import './feature/container';\n",
        'feature/container.ts': [
          "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
          ...Object.entries(imports).map(([name, specifier]) => `import { ${name} } from '${specifier}';`),
          `export const container = defineBuilderConfig({ name: 'App', injections: [${Object.keys(imports).map((name) => `{ token: ${name} }`).join(', ')}] });`,
          '',
        ].join('\n'),
      });
      const { missing, errors } = await oneShot(kind, dir);
      for (const specifier of Object.values(imports)) expect(errors).toContain(`unresolved-import "${specifier}"`);
      const expected = [
        'plain.ts', 'plain.tsx', 'plain.d.ts', 'plain/index.ts', 'plain/index.tsx', 'plain/index.d.ts',
        'js.ts', 'js.tsx', 'js.d.ts',
        'jsx.tsx', 'jsx.ts', 'jsx.d.ts',
        'mjs.mts', 'mjs.d.mts',
        'cjs.cts', 'cjs.d.cts',
      ].map((name) => path.join(dir, 'feature', name));
      expect(missing).toEqual(expect.arrayContaining(expected));
      expect(missing.filter((file) => /aliased|not-installed/.test(file))).toEqual([]);
    }, 60_000);
  });
}
