import { mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createServer, type Plugin, type ViteDevServer } from 'vite';
import { memberBuilding } from './helpers/short-members';

// Vite dev server, built plugin (packages/unplugin/dist). A real watcher: watch:null skips the transform cache.

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const pluginRequire = createRequire(path.join(repoRoot, 'packages/unplugin/package.json'));
const syringe = path.join(repoRoot, 'packages/neosyringe').replace(/\\/g, '/');
/** The text of `new Name(...)`, parentheses balanced, so a later read of the same accessor in the file does not count. */
function constructorCall(code: string, name: string): string {
  const marker = `new ${name}(`;
  const start = code.indexOf(marker);
  if (start < 0) return '';
  let depth = 0;
  for (let index = start + marker.length - 1; index < code.length; index += 1) {
    const char = code[index];
    if (char === '(') depth += 1;
    else if (char === ')') {
      depth -= 1;
      if (depth === 0) return code.slice(start, index + 1);
    }
  }
  return '';
}
/** `UserService` is wired to the `Db`: its constructor call reads the accessor that builds `new Db()` (a short name holds no token). */
function expectWiresDb(code: string): void {
  const db = memberBuilding(code, 'Db');
  expect(db, 'an accessor builds the Db').toBeDefined();
  expect(constructorCall(code, 'UserService')).toContain(`this.${db ?? ''}(`);
}
/** The code an environment serves for the container. A server one names an import through an object of its own. */
async function servedContainer(server: ViteDevServer | undefined, environment: string): Promise<string> {
  const served = await server?.environments[environment]?.transformRequest('/container.ts');
  return (served?.code ?? '').replace(/\(0,__vite_ssr_import_\d+__\.(\w+)\)|__vite_ssr_import_\d+__\./g, '$1');
}
const dirs: string[] = [];
const servers: ViteDevServer[] = [];
const originalCwd = process.cwd();

const SERVICES = [
  'export interface ILogger { log(m: string): void }',
  'export class ConsoleLogger implements ILogger { log(m: string) { console.log(m); } }',
  'export class Db { q() { return 1; } }',
  'export class UserService { constructor(private logger: ILogger) {} }',
  '',
].join('\n');

const SERVICES_DB = [
  'export interface ILogger { log(m: string): void }',
  'export class ConsoleLogger implements ILogger { log(m: string) { console.log(m); } }',
  'export class Db { q() { return 1; } }',
  'export class UserService { constructor(private logger: ILogger, private db: Db) {} }',
  '',
].join('\n');

const CONTAINER = [
  "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';",
  "import { ConsoleLogger, Db, UserService, type ILogger } from './services';",
  'export const container = defineBuilderConfig({ name: \'App\', injections: [',
  '  { token: useInterface<ILogger>(), provider: ConsoleLogger }, { token: Db }, { token: UserService },',
  '] });',
  '',
].join('\n');

const PARTIAL = [
  "import { definePartialConfig } from '@djodjonx/neosyringe';",
  'export const partial = definePartialConfig({ injections: [] });',
  '',
].join('\n');

const PARTIAL_MAIL = [
  "import { definePartialConfig } from '@djodjonx/neosyringe';",
  "import { Mailer } from './mailer';",
  'export const partial = definePartialConfig({ injections: [{ token: Mailer }] });',
  '',
].join('\n');

afterEach(async () => {
  process.chdir(originalCwd);
  for (const server of servers) await server.close();
  servers.length = 0;
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  dirs.length = 0;
});

function place(dir: string, name: string, text: string): void {
  const full = path.join(dir, name);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text);
}

function project(files: Record<string, string>): { dir: string; project: string } {
  // os.tmpdir() is an 8.3 short path on the Windows CI runner; Vite isFileLoadingAllowed rejects it (node_modules/.pnpm/vite@8.3.6_@types+node@25.0.9_esbuild@0.27.2_jiti@2.6.1_terser@5.51.2_yaml@2.8.2/node_modules/vite/dist/node/chunks/node.js:18008).
  const dir = realpathSync.native(mkdtempSync(path.join(tmpdir(), 't24-vite-')));
  dirs.push(dir);
  for (const [name, text] of Object.entries(files)) place(dir, name, text);
  const config = path.join(dir, 'tsconfig.json');
  writeFileSync(config, JSON.stringify({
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
  return { dir, project: config };
}

function recorder(kind: 'watchChange' | 'hotUpdate', read: () => Promise<string>): {
  plugin: Plugin;
  done: Promise<void>;
  arm: () => void;
  code: () => string;
} {
  let armed = false;
  let captured = '';
  let resolve: () => void = () => {};
  const done = new Promise<void>((settle) => {
    resolve = settle;
  });
  // Read inside the hook: Vite's later soft pass has not replaced a hard invalidation yet.
  const fire = async (): Promise<void> => {
    if (!armed) return;
    captured = await read();
    resolve();
  };
  const plugin: Plugin = {
    name: 't24-recorder',
    enforce: 'post',
    watchChange() {
      if (kind === 'watchChange') return fire();
      return undefined;
    },
    hotUpdate() {
      if (kind === 'hotUpdate') return fire();
      return undefined;
    },
  };
  return {
    plugin,
    done,
    arm() {
      armed = true;
    },
    code: () => captured,
  };
}

interface PluginFactory {
  neoSyringePlugin: { vite: (options: { project: string }) => Plugin };
}

interface Opened {
  server: ViteDevServer;
  done: Promise<void>;
  arm: () => void;
  code: () => string;
}

interface OpenOptions {
  /** The environment the container is read in. `worker` is one of the project, as a framework adds them. */
  environment?: 'client' | 'ssr' | 'worker';
  /** The plugin instance, when two servers share it. */
  plugin?: Plugin;
  perEnvironmentWatchChangeDuringDev?: boolean;
}

function syringePlugin(config: string): Plugin {
  const loaded = pluginRequire('./dist/index.cjs') as PluginFactory;
  return loaded.neoSyringePlugin.vite({ project: config });
}

async function open(
  dir: string,
  config: string,
  hmr: boolean,
  kind: 'watchChange' | 'hotUpdate',
  { environment = 'client', plugin = syringePlugin(config), perEnvironmentWatchChangeDuringDev = false }: OpenOptions = {},
): Promise<Opened> {
  let server: ViteDevServer | undefined;
  const recorded = recorder(kind, () => servedContainer(server, environment));
  server = await createServer({
    root: dir,
    configFile: false,
    logLevel: 'silent',
    appType: 'custom',
    server: { middlewareMode: true, hmr, ws: false, watch: {}, perEnvironmentWatchChangeDuringDev },
    environments: { worker: {} },
    optimizeDeps: { noDiscovery: true },
    plugins: [plugin, recorded.plugin],
  });
  servers.push(server);
  return { server, done: recorded.done, arm: recorded.arm, code: recorded.code };
}

function settled(server: ViteDevServer, quietMs = 100): Promise<void> {
  // A replayed creation event starts chokidar's 50 ms per-path change throttle; wait until raw goes quiet.
  const watcher = server.watcher;
  return new Promise((resolve) => {
    let timer = setTimeout(finish, quietMs);
    const onRaw = (): void => {
      clearTimeout(timer);
      timer = setTimeout(finish, quietMs);
    };
    function finish(): void {
      clearTimeout(timer);
      watcher.off('raw', onRaw);
      resolve();
    }
    watcher.on('raw', onRaw);
  });
}

function untilHook(done: Promise<void>, file: string, kind: 'watchChange' | 'hotUpdate'): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`no ${kind} after writing ${file} within 20000 ms`));
    }, 20_000);
    done.then(() => {
      clearTimeout(timer);
      resolve();
    }, (error: unknown) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

describe('t24 vite dev invalidation', () => {
  it('t24 vite dev server serves the new container with hmr off', async () => {
    const { dir, project: config } = project({ 'container.ts': CONTAINER, 'services.ts': SERVICES });
    process.chdir(dir);
    try {
      const { server, done, arm, code } = await open(dir, config, false, 'watchChange');
      const first = await server.environments.client.transformRequest('/container.ts');
      expect(first?.code).toContain('new UserService(');
      await settled(server);
      arm();
      place(dir, 'services.ts', SERVICES_DB);
      await untilHook(done, 'services.ts', 'watchChange');
      expectWiresDb(code());
    } finally {
      process.chdir(originalCwd);
    }
  }, 60_000);

  it('t24 vite dev server serves the new container with hmr on', async () => {
    const { dir, project: config } = project({ 'container.ts': CONTAINER, 'services.ts': SERVICES });
    process.chdir(dir);
    try {
      const { server, done, arm, code } = await open(dir, config, true, 'hotUpdate');
      const first = await server.environments.client.transformRequest('/container.ts');
      expect(first?.code).toContain('new UserService(');
      await settled(server);
      arm();
      place(dir, 'services.ts', SERVICES_DB);
      await untilHook(done, 'services.ts', 'hotUpdate');
      expectWiresDb(code());
    } finally {
      process.chdir(originalCwd);
    }
  }, 60_000);

  it('t24 partial behind a barrel vite', async () => {
    const { dir, project: config } = project({
      'container.ts': [
        "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
        "import { partial } from './index';",
        "export const container = defineBuilderConfig({ name: 'App', extends: [partial], injections: [] });",
        '',
      ].join('\n'),
      'index.ts': "export { partial } from './partial';\n",
      'partial.ts': PARTIAL,
      'mailer.ts': 'export class Mailer { send() { return 1; } }\n',
    });
    process.chdir(dir);
    try {
      const { server, done, arm, code } = await open(dir, config, false, 'watchChange');
      const first = await server.environments.client.transformRequest('/container.ts');
      expect(first?.code).toContain('class ');
      await settled(server);
      arm();
      place(dir, 'partial.ts', PARTIAL_MAIL);
      await untilHook(done, 'partial.ts', 'watchChange');
      expect(memberBuilding(code(), 'Mailer'), 'an accessor builds the Mailer of the partial').toBeDefined();
    } finally {
      process.chdir(originalCwd);
    }
  }, 60_000);

  for (const environment of ['ssr', 'worker'] as const) {
    it(`t24 the ${environment} environment serves the new container`, async () => {
      const { dir, project: config } = project({ 'container.ts': CONTAINER, 'services.ts': SERVICES });
      process.chdir(dir);
      try {
        const { server, done, arm, code } = await open(dir, config, false, 'watchChange', { environment });
        expect(await servedContainer(server, environment)).toContain('new UserService(');
        await settled(server);
        arm();
        place(dir, 'services.ts', SERVICES_DB);
        await untilHook(done, 'services.ts', 'watchChange');
        expectWiresDb(code());
      } finally {
        process.chdir(originalCwd);
      }
    }, 60_000);
  }

  it('t24 the server runs the new container after a constructor changed', async () => {
    const user = (parameters: string, first: string): string => [
      "import type { Cat, Dog } from './animals';",
      `export class User { constructor(${parameters}) {} says() { return '${first} ' + this.cat.says() + this.dog.says(); } }`,
      '',
    ].join('\n');
    const { dir, project: config } = project({
      'main.ts': "import { container } from './container';\nimport { User } from './user';\nexport const said = () => container.resolve(User).says();\n",
      'container.ts': [
        "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
        "import { Cat, Dog } from './animals';",
        "import { User } from './user';",
        "export const container = defineBuilderConfig({ name: 'App', injections: [{ token: Cat }, { token: Dog }, { token: User }] });",
        '',
      ].join('\n'),
      'animals.ts': "export class Cat { cat = 1; says() { return 'cat'; } }\nexport class Dog { dog = 1; says() { return 'dog'; } }\n",
      'user.ts': user('private cat: Cat, private dog: Dog', 'old'),
    });
    process.chdir(dir);
    try {
      const { server, done, arm } = await open(dir, config, false, 'watchChange');
      const said = async (): Promise<unknown> => {
        const main = await server.ssrLoadModule('/main.ts');
        return main.said();
      };
      expect(await said()).toBe('old catdog');
      await settled(server);
      arm();
      place(dir, 'user.ts', user('private dog: Dog, private cat: Cat', 'new'));
      await untilHook(done, 'user.ts', 'watchChange');
      await vi.waitFor(async () => expect(await said()).toBe('new catdog'), { timeout: 10_000, interval: 100 });
    } finally {
      process.chdir(originalCwd);
    }
  }, 60_000);

  it('t24 a hook Vite calls once per environment invalidates each container once', async () => {
    const { dir, project: config } = project({ 'container.ts': CONTAINER, 'services.ts': SERVICES });
    process.chdir(dir);
    try {
      const { server, done, arm, code } = await open(dir, config, false, 'watchChange', { environment: 'ssr', perEnvironmentWatchChangeDuringDev: true });
      const invalidated: string[] = [];
      for (const environment of Object.values(server.environments)) {
        await environment.transformRequest('/container.ts');
        const graph = environment.moduleGraph;
        const invalidate = graph.invalidateModule.bind(graph);
        // The real call, and its name when the plugin makes it: a hard invalidation of the container with a timestamp of its own.
        graph.invalidateModule = (mod, ...rest) => {
          if (mod.url === '/container.ts') invalidated.push(environment.name);
          invalidate(mod, ...rest);
        };
      }
      await settled(server);
      arm();
      place(dir, 'services.ts', SERVICES_DB);
      await untilHook(done, 'services.ts', 'watchChange');
      expectWiresDb(code());
      expect(invalidated.toSorted()).toEqual(['client', 'ssr', 'worker']);
    } finally {
      process.chdir(originalCwd);
    }
  }, 60_000);

  it('t24 two servers on one plugin instance each serve the new container', async () => {
    const { dir, project: config } = project({ 'container.ts': CONTAINER, 'services.ts': SERVICES });
    process.chdir(dir);
    try {
      const plugin = syringePlugin(config);
      const opened: Opened[] = [];
      // Nuxt opens one server for the page and one for the server code.
      for (const environment of ['ssr', 'client'] as const) opened.push(await open(dir, config, false, 'watchChange', { environment, plugin }));
      for (const { server } of opened) {
        for (const environment of [server.environments.client, server.environments.ssr]) await environment.transformRequest('/container.ts');
        await settled(server);
      }
      for (const { arm } of opened) arm();
      place(dir, 'services.ts', SERVICES_DB);
      for (const { done, code } of opened) {
        await untilHook(done, 'services.ts', 'watchChange');
        expectWiresDb(code());
      }
    } finally {
      process.chdir(originalCwd);
    }
  }, 60_000);

  // The page asks for main.ts first, and nothing asks for the container while main.ts is refused.
  for (const order of ['together', 'container first', 'alias first'] as const) {
    it(`t24 a file with a resolve call is checked with the new paths of the tsconfig, changed with the container (${order})`, async () => {
      const main = (name: string): string => `import { container } from './container';\nimport { UserService } from './services';\nexport const ${name} = container.resolve(UserService);\n`;
      const { dir, project: config } = project({ 'main.ts': main('first'), 'container.ts': CONTAINER, 'services.ts': SERVICES });
      process.chdir(dir);
      try {
        const { server } = await open(dir, config, false, 'watchChange');
        const served = async (): Promise<string> => (await server.environments.client.transformRequest('/main.ts'))?.code ?? '';
        expect(await served()).toContain('const first = container.resolve(UserService)');
        await server.environments.client.transformRequest('/container.ts');
        await settled(server);
        const tsconfig: { compilerOptions: { paths: Record<string, string[]> } } = JSON.parse(readFileSync(config, 'utf8'));
        tsconfig.compilerOptions.paths['@app/*'] = ['./*'];
        const saveAlias = (): void => place(dir, 'tsconfig.json', JSON.stringify(tsconfig));
        if (order === 'alias first') {
          // Seen by the watcher alone: nothing asks for a module between the two saves.
          const seen = new Promise<void>((resolve) => {
            server.watcher.on('change', (file) => {
              if (file.endsWith('tsconfig.json')) resolve();
            });
          });
          saveAlias();
          await seen;
          await settled(server);
        }
        place(dir, 'container.ts', CONTAINER.replace("'./services'", "'@app/services'"));
        place(dir, 'main.ts', main('second'));
        if (order === 'container first') await vi.waitFor(() => expect(served()).rejects.toThrow('NEO_MISSING_PROVIDER'), { timeout: 10_000, interval: 100 });
        if (order !== 'alias first') saveAlias();
        await vi.waitFor(async () => expect(await served()).toContain('const second = container.resolve(UserService)'), { timeout: 10_000, interval: 100 });
      } finally {
        process.chdir(originalCwd);
      }
    }, 60_000);
  }
});
