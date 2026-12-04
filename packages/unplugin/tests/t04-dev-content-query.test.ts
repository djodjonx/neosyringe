import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { build, createServer, type ViteDevServer } from 'vite';
import { neoSyringePlugin } from '../src/index';
import { Workspace } from './helpers/session-harness';

/**
 * Topic 04. A Vite id whose query is `raw`, `url`, `worker` or `sharedworker` is a wrapper, not the file.
 * Recording it must not hide the parent from a child container requested afterwards.
 */

const TEST_TIMEOUT = 30_000;

const workspace = new Workspace();
afterEach(() => workspace.release());

const TYPES = [
  'export interface ILogger { log(m: string): string }',
  "export class ConsoleLogger implements ILogger { log(m: string) { return 'log:' + m; } }",
  'export class UserService { constructor(readonly logger: ILogger) {} }',
  'export class MissingDep { constructor() {} }',
  'export class NeedsMissing { constructor(readonly dep: MissingDep) {} }',
  '',
].join('\n');

const PARENT = [
  "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';",
  "import { ConsoleLogger, type ILogger } from './types';",
  "export const parent = defineBuilderConfig({ name: 'P', injections: [{ token: useInterface<ILogger>(), provider: ConsoleLogger }] });",
  '',
].join('\n');

const CHILD = [
  "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
  "import { UserService } from './types';",
  "import { parent } from './parent';",
  "export const child = defineBuilderConfig({ name: 'C', useContainer: parent, injections: [{ token: UserService }] });",
  '',
].join('\n');

const CHILD2 = [
  "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
  "import { NeedsMissing } from './types';",
  "import { parent } from './parent';",
  "export const child2 = defineBuilderConfig({ name: 'C2', useContainer: parent, injections: [{ token: NeedsMissing }] });",
  '',
].join('\n');

const ENTRY = [
  "import { child } from './child';",
  "import { parent } from './parent';",
  'export const containers = { child, parent };',
  '',
].join('\n');

const ENTRY_RAW = [
  "import { child } from './child';",
  "import { parent } from './parent';",
  "import src from './parent.ts?raw';",
  'export const containers = { child, parent, src };',
  '',
].join('\n');

function project(): string {
  const dir = workspace.tempDir('t04-query-');
  workspace.chdir(dir);
  workspace.writeTsconfig(dir);
  workspace.writeFiles(dir, {
    'types.ts': TYPES,
    'parent.ts': PARENT,
    'child.ts': CHILD,
    'child2.ts': CHILD2,
    'entry.ts': ENTRY,
    'entry-raw.ts': ENTRY_RAW,
  });
  return dir;
}

async function serve(dir: string): Promise<ViteDevServer> {
  const plugin = neoSyringePlugin.vite({ project: path.join(dir, 'tsconfig.json') });
  return createServer({
    root: dir,
    configFile: false,
    logLevel: 'silent',
    appType: 'custom',
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    plugins: [plugin],
  });
}

function childContainer(code: string): string {
  const marker = 'class NeoContainer_';
  let from = 0;
  for (;;) {
    const start = code.indexOf(marker, from);
    if (start < 0) return '';
    const open = code.indexOf('{', start);
    if (open < 0) return '';
    let depth = 0;
    for (let index = open; index < code.length; index += 1) {
      const char = code[index];
      if (char === '{') depth += 1;
      else if (char === '}') {
        depth -= 1;
        if (depth === 0) {
          const text = code.slice(start, index + 1);
          if (text.includes('UserService')) return text;
          break;
        }
      }
    }
    from = open + 1;
  }
}

async function built(dir: string, entry: string): Promise<string> {
  const plugin = neoSyringePlugin.vite({ project: path.join(dir, 'tsconfig.json') });
  const output = await build({
    root: dir,
    configFile: false,
    logLevel: 'silent',
    plugins: [plugin],
    build: {
      write: false,
      minify: false,
      lib: { entry: path.join(dir, entry), formats: ['es'], fileName: 'out' },
    },
  });
  const list = Array.isArray(output) ? output : [output];
  return list.flatMap((item) => {
    if (!item || typeof item !== 'object' || !('output' in item)) return [];
    return item.output.map((chunk) => (chunk.type === 'chunk' ? chunk.code : ''));
  }).join('\n');
}

describe('a Vite content query is not the file', () => {
  it('a child is transformed after its parent was requested with ?raw', async () => {
    const dir = project();
    const server = await serve(dir);
    try {
      const raw = await server.transformRequest('/parent.ts?raw');
      const child = await server.transformRequest('/child.ts');
      expect(child?.code).toContain('class NeoContainer_');
      expect(raw?.code).toContain('defineBuilderConfig(');
      expect(raw?.code).not.toContain('NeoContainer_');
    } finally {
      await server.close();
    }
  }, TEST_TIMEOUT);

  it('a child is transformed when ?raw is requested after the parent was served', async () => {
    const dir = project();
    const server = await serve(dir);
    try {
      await server.transformRequest('/parent.ts');
      await server.transformRequest('/parent.ts?raw');
      const child = await server.transformRequest('/child.ts');
      expect(child?.code).toContain('class NeoContainer_');
    } finally {
      await server.close();
    }
  }, TEST_TIMEOUT);

  it('a child is transformed after its parent was requested with ?url', async () => {
    const dir = project();
    const server = await serve(dir);
    try {
      const url = await server.transformRequest('/parent.ts?url');
      const child = await server.transformRequest('/child.ts');
      expect(child?.code).toContain('class NeoContainer_');
      expect(url?.code).not.toContain('NeoContainer_');
    } finally {
      await server.close();
    }
  }, TEST_TIMEOUT);

  it('a vite build that also imports the container with ?raw gives the same container', async () => {
    const dir = project();
    const plain = childContainer(await built(dir, 'entry.ts'));
    const withRaw = childContainer(await built(dir, 'entry-raw.ts'));
    expect(plain).toContain('class NeoContainer_');
    expect(withRaw).toBe(plain);
  }, TEST_TIMEOUT);

  it('the missing-injection error is still reported after a ?raw request', async () => {
    const dir = project();
    const server = await serve(dir);
    try {
      await server.transformRequest('/parent.ts?raw');
      let message = '';
      try {
        await server.transformRequest('/child2.ts');
      } catch (error) {
        message = error instanceof Error ? error.message : String(error);
      }
      expect(message).toMatch(/Missing injection/);
      expect(message).toContain('MissingDep');
    } finally {
      await server.close();
    }
  }, TEST_TIMEOUT);
});
