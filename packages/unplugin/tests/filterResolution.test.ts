import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { diskFiles, selectBinding, type CompilerBinding } from '@djodjonx/neosyringe-core/context';
import { afterEach, describe, expect, it } from 'vitest';
import { neoSyringePlugin } from '../src/index';
import { callsCanReachNeoSyringe, type FilterMemo } from '../src/markerUtils';

// Acceptance line -> test (`describe::test`):
// A9 a kept resolution::unobserved resolution not reused
// A6 a kept resolution::a dev server sees a types folder built later

const scratch: string[] = [];

afterEach(() => {
  for (const directory of scratch.splice(0)) rmSync(directory, { recursive: true, force: true });
});

function bindingOf(): CompilerBinding {
  const picked = selectBinding();
  if ('unsupported' in picked) throw new Error(picked.unsupported);
  return picked.binding;
}

describe('a kept resolution', () => {
  it('unobserved resolution not reused', () => {
    const cwd = realpathSync(mkdtempSync(path.join(tmpdir(), 'filter-resolution-')));
    scratch.push(cwd);
    mkdirSync(cwd, { recursive: true });
    writeFileSync(path.join(cwd, 'main.ts'), "import { make } from './barrel';\nexport const container = make({ injections: [] });\n");
    writeFileSync(path.join(cwd, 'barrel.ts'), "export { defineBuilderConfig as make } from '@djodjonx/neosyringe';\n");
    const main = path.join(cwd, 'main.ts');
    const real = bindingOf();
    const project = real.resolveProject({ cwd, fallback: true });

    /** Two filter calls with one memo: how often the binding was asked, and what each call answered. */
    const twice = (resolveModule: CompilerBinding['resolveModule']) => {
      let asked = 0;
      const binding: CompilerBinding = {
        ...real,
        resolveModule: (...args) => {
          asked += 1;
          return resolveModule(...args);
        },
      };
      const memo: FilterMemo = { entries: new Map() };
      const call = (): boolean => callsCanReachNeoSyringe(readFileSync(main, 'utf8'), main, { binding, files: diskFiles, project, memo });
      return { answers: [call(), call()], asked };
    };

    // A resolution that never looked at `files` (a Deno project reads its own graph) cannot be checked again.
    const unobserved = twice((specifier, from, options) => real.resolveModule(specifier, from, options));
    const observed = twice((...args) => real.resolveModule(...args));
    expect({ unobserved, observed }).toEqual({ unobserved: { answers: [true, true], asked: 2 }, observed: { answers: [true, true], asked: 1 } });
  });

  it('a dev server sees a types folder built later', async () => {
    const cwd = realpathSync(mkdtempSync(path.join(tmpdir(), 'filter-resolution-')));
    scratch.push(cwd);
    const neosyringe = fileURLToPath(new URL('../../neosyringe/src/index.ts', import.meta.url));
    const files: Record<string, string> = {
      'tsconfig.json': JSON.stringify({
        compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', strict: true, noLib: true, types: [], baseUrl: '.', paths: { '@djodjonx/neosyringe': [neosyringe] } },
        include: ['*.ts'],
      }),
      'app.ts': "import { make } from 'pkg';\nclass Service {}\nexport const container = make({ injections: [{ token: Service }] });\n",
      'node_modules/pkg/package.json': JSON.stringify({ name: 'pkg', type: 'module', types: './dist/index.d.ts', main: './index.js' }),
      'node_modules/pkg/index.js': 'export function make(config) { return config; }\n',
    };
    const write = (name: string, text: string): void => {
      mkdirSync(path.dirname(path.join(cwd, name)), { recursive: true });
      writeFileSync(path.join(cwd, name), text);
    };
    for (const [name, text] of Object.entries(files)) write(name, text);

    const plugin = neoSyringePlugin.vite({ project: path.join(cwd, 'tsconfig.json') });
    const hook = (name: string, ...args: unknown[]): unknown => {
      const own: unknown = Reflect.get(plugin, name);
      return typeof own === 'function' ? Reflect.apply(own, {}, args) : undefined;
    };
    const app = path.join(cwd, 'app.ts');
    /** True when the transform of the app generated its container. */
    const generated = (): boolean => JSON.stringify(hook('transform', readFileSync(app, 'utf8'), app) ?? '').includes('NEO_CONTAINER_DESTROYED');
    hook('configResolved', { command: 'serve', root: cwd });
    await hook('configureServer', { environments: {} });
    try {
      hook('buildStart', {});
      const before = generated();
      // No watcher event, and no new build: a dev server has one for its whole life.
      write('node_modules/pkg/dist/index.d.ts', "export { defineBuilderConfig as make } from '@djodjonx/neosyringe';\n");
      expect([before, generated()]).toEqual([false, true]);
    } finally {
      hook('closeBundle');
    }
  });
});
