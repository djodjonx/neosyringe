import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { build, createServer, type Rollup } from 'vite';
import { watch as rolldownWatch } from 'rolldown';
import { neoSyringePlugin } from '../src/index';
import { liveSession } from '../src/session';
import { NEO, Workspace, stateOf } from './helpers/session-harness';

/**
 * Topic 04, close. A Vite dev server never runs a `closeWatcher` (that hook is the Rollup watcher's): the session
 * it opened ends when the server closes. A Vite build in watch mode keeps it until its watcher closes.
 */

const workspace = new Workspace();
afterEach(() => workspace.release());

const APP = `${NEO}\nimport { Dep } from './dep';\nexport const c = defineBuilderConfig({ injections: [{ token: Dep }] });\n`;

function project(prefix: string): string {
  const dir = workspace.tempDir(prefix);
  workspace.chdir(dir);
  workspace.writeTsconfig(dir);
  workspace.writeFiles(dir, { 'app.ts': APP, 'dep.ts': 'export class Dep { constructor() {} }\n' });
  return dir;
}

describe('T04 close of a Vite dev server and of a watch build', () => {
  it('T04-C1 a Vite dev server releases the project session when it closes', async () => {
    const dir = project('t04-c1-');
    const plugin = neoSyringePlugin.vite({ project: path.join(dir, 'tsconfig.json') });
    const server = await createServer({
      root: dir,
      configFile: false,
      logLevel: 'silent',
      appType: 'custom',
      server: { middlewareMode: true, hmr: false, watch: null },
      optimizeDeps: { noDiscovery: true },
      plugins: [plugin],
    });
    try {
      const served = await server.transformRequest('/app.ts');
      expect(served?.code).toContain('new Dep()');
      expect(liveSession(stateOf(plugin), 'client')).toBeDefined();
    } finally {
      await server.close();
    }
    expect(liveSession(stateOf(plugin), 'client')).toBeUndefined();
  });

  it('T04-C2 a vite build in watch mode keeps the session until the watcher closes', async () => {
    const dir = project('t04-c2-');
    const plugin = neoSyringePlugin.vite({ project: path.join(dir, 'tsconfig.json') });
    const output = await build({
      root: dir,
      configFile: false,
      logLevel: 'silent',
      plugins: [plugin],
      build: {
        write: false,
        minify: false,
        watch: {},
        lib: { entry: path.join(dir, 'app.ts'), formats: ['es'], fileName: 'out' },
      },
    });
    const watcher = output as Rollup.RollupWatcher;
    try {
      await new Promise<void>((resolve, reject) => {
        watcher.on('event', (event) => {
          if (event.code === 'END') resolve();
          if (event.code === 'ERROR') reject(event.error);
        });
      });
      expect(liveSession(stateOf(plugin), 'client')).toBeDefined();
    } finally {
      await watcher.close();
    }
    expect(liveSession(stateOf(plugin), 'client')).toBeUndefined();
  });

  it('T04-C3 a rolldown watch build releases the project session when its watcher closes', async () => {
    const dir = project('t04-c3-');
    const plugin = neoSyringePlugin.rolldown({ project: path.join(dir, 'tsconfig.json') });
    const watcher = rolldownWatch({
      cwd: dir,
      input: path.join(dir, 'app.ts'),
      platform: 'node',
      logLevel: 'silent',
      plugins: [plugin],
      output: { dir: path.join(dir, 'dist'), format: 'esm' },
    });
    try {
      await new Promise<void>((resolve, reject) => {
        watcher.on('event', (event) => {
          if (event.code === 'END') resolve();
          if (event.code === 'ERROR') reject(event.error);
        });
      });
      expect(liveSession(stateOf(plugin), undefined)).toBeDefined();
    } finally {
      await watcher.close();
    }
    expect(liveSession(stateOf(plugin), undefined)).toBeUndefined();
  });
});
