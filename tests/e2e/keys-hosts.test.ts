import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { buildWithWebpack, rolldownProject } from './helpers/bundler-builds';

/**
 * #574: the keys of a container come from the container's own reads. A host that keeps the container module across an edit, or
 * across two builds, answers a spelling a call starts to write afterwards. The built plugin: needs `pnpm build`.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const pluginRequire = createRequire(path.resolve(here, '../../packages/unplugin/package.json'));
const HOSTS = 60_000;

const CONTAINER = `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
export class Foo { readonly name = 'foo'; }
export const c = defineBuilderConfig({ injections: [{ token: useInterface<Foo>(), provider: Foo }] });
`;

/** The one file an edit changes. Its second edition is the first line of the program that writes the token by the class. */
const calls = (edition: 1 | 2): string => edition === 1
  ? `export const edition = 1;
export function read(): string { return 'none'; }
`
  : `import { c, Foo } from './container';
export const edition = 2;
export function read(): string {
  try { return c.resolve(Foo).name; } catch (error) { return String(error); }
}
`;

const files = (edition: 1 | 2): Record<string, string> => ({
  'container.ts': CONTAINER,
  'calls.ts': calls(edition),
  // The container is a module of the first build already, so an edit has a compiled one to keep.
  'app.ts': "export { c } from './container';\nexport { edition, read } from './calls';\n",
});

interface Loaded {
  edition: number;
  read: () => string;
}

function execute(code: string): Loaded {
  const module = { exports: {} as Loaded };
  new Function('module', 'exports', 'require', code)(module, module.exports, createRequire(import.meta.url));
  return module.exports;
}

type Plugin = (options: { project: string }) => unknown;

interface DevServer {
  ssrLoadModule: (url: string) => Promise<unknown>;
  watcher: { emit: (event: 'change', file: string) => boolean };
  close: () => Promise<void>;
}

function plugin(host: 'vite' | 'webpack', dir: string): unknown {
  const api = pluginRequire('./dist/index.cjs') as { neoSyringePlugin: Record<'vite' | 'webpack', Plugin> };
  return api.neoSyringePlugin[host]({ project: path.join(dir, 'tsconfig.json') });
}

describe('a spelling written after the container was compiled', () => {
  it('vite dev edit', async () => {
    const dir = rolldownProject(files(1));
    const vite = pluginRequire('vite') as { createServer: (config: object) => Promise<DevServer> };
    let server: DevServer | undefined;
    try {
      server = await vite.createServer({
        configFile: false,
        root: dir,
        logLevel: 'silent',
        appType: 'custom',
        server: { middlewareMode: true, ws: false },
        optimizeDeps: { noDiscovery: true },
        plugins: [plugin('vite', dir)],
      });
      const load = async (): Promise<Loaded> => await server!.ssrLoadModule('/calls.ts') as Loaded;
      await server.ssrLoadModule('/container.ts');
      expect((await load()).read()).toBe('none');

      const file = path.join(dir, 'calls.ts');
      writeFileSync(file, calls(2));
      // The event of the watcher, sent at once: the test does not depend on how late the file system reports.
      server.watcher.emit('change', file);
      const edited = await vi.waitFor(async () => {
        const loaded = await load();
        if (loaded.edition !== 2) throw new Error('the edit is not served yet');
        return loaded;
      }, { timeout: 20_000 });

      expect(edited.read()).toBe('foo');
    } finally {
      await server?.close();
      rmSync(dir, { recursive: true, force: true });
    }
  }, HOSTS);

  // webpack already builds the container again after an edit of a file of the program. The file edited here is not one: it is
  // `calls.tsx`, which the project does not include, imported through an alias.
  it('webpack watch edit', async () => {
    const dir = rolldownProject({
      'container.ts': CONTAINER,
      'calls.tsx': calls(1),
      'app.ts': "export { c } from './container';\n// @ts-ignore: an alias of the bundler\nexport { edition, read } from '#calls';\n",
    });
    const webpack = pluginRequire('webpack') as typeof import('../../packages/unplugin/node_modules/webpack');
    let watching: { close: (done: () => void) => void } | undefined;
    try {
      const compiler = webpack({
        mode: 'production',
        target: 'node',
        context: dir,
        entry: path.join(dir, 'app.ts'),
        output: { path: path.join(dir, 'dist'), filename: 'app.cjs', library: { type: 'commonjs2' } },
        resolve: { extensions: ['.ts', '.js'], alias: { '#calls': path.join(dir, 'calls.tsx') } },
        module: { rules: [{ test: /\.tsx?$/, use: [path.join(here, 'helpers/esbuild-ts-loader.cjs')] }] },
        plugins: [plugin('webpack', dir) as never],
        optimization: { minimize: false },
        infrastructureLogging: { level: 'error' },
      });
      const answers = await new Promise<string[]>((resolve, reject) => {
        const read: string[] = [];
        watching = compiler.watch({ aggregateTimeout: 50, poll: 100 }, (error, stats) => {
          try {
            if (error) throw error;
            if (stats?.hasErrors()) throw new Error(stats.toString({ errors: true }));
            const built = execute(readFileSync(path.join(dir, 'dist/app.cjs'), 'utf8'));
            if (built.edition !== read.length + 1) return;
            read.push(built.read());
            if (built.edition === 2) resolve(read);
            else writeFileSync(path.join(dir, 'calls.tsx'), calls(2));
          } catch (failure) {
            reject(failure instanceof Error ? failure : new Error(String(failure)));
          }
        });
      });

      expect(answers).toEqual(['none', 'foo']);
    } finally {
      await new Promise<void>((done) => (watching ? watching.close(done) : done()));
      rmSync(dir, { recursive: true, force: true });
    }
  }, HOSTS);

  it('webpack disk cache', async () => {
    const dir = rolldownProject(files(1));
    const cache = { type: 'filesystem', cacheDirectory: path.join(dir, '.cache') };
    try {
      const first = execute((await buildWithWebpack(files(1), { dir, cache })).code);
      // Only the calling file changes: the container module comes from the cache.
      const second = execute((await buildWithWebpack(files(2), { dir, cache })).code);

      expect([first.edition, first.read(), second.edition, second.read()]).toEqual([1, 'none', 2, 'foo']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, HOSTS);
});
