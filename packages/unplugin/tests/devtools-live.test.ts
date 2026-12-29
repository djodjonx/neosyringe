import type { SpawnSyncReturns } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createServer, type ViteDevServer } from 'vite';
import { afterEach, describe, expect, it, vi } from 'vitest';

// The devtools module imports @djodjonx/neosyringe-ui from dist. Follow src so the page needs no fresh UI build.
vi.mock('@djodjonx/neosyringe-ui', () => import('../../ui/src/index'));
import { neoSyringePlugin } from '../src/index';

/** `deno` is the one command faked: only `spawnSync` is replaced, it answers with the modules of the test. */
const deno = vi.hoisted(() => ({ modules: [] as unknown[] }));

vi.mock('node:child_process', async (actual) => {
  const real = await actual<typeof import('node:child_process')>();
  return {
    ...real,
    spawnSync: (command: string, args: readonly string[], options: object): SpawnSyncReturns<string> => {
      if (path.basename(command) !== 'deno') return real.spawnSync(command, [...args], { ...options, encoding: 'utf8' });
      const stdout = args[0] === '--version' ? 'deno 2.9.9 (stable)\n' : JSON.stringify({ version: 1, modules: deno.modules });
      return { pid: 1, status: 0, signal: null, stdout, stderr: '', output: [null, stdout, ''] };
    },
  };
});

const closers: (() => Promise<void> | void)[] = [];

afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close();
});

/** A temporary project with these files: its folder, with `/`. */
function folder(files: Readonly<Record<string, string>>): { root: string; write: (name: string, text: string) => string } {
  // `.native` expands the 8.3 short names of a Windows runner.
  const root = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'neo-devtools-live-'))).replace(/\\/g, '/');
  closers.push(() => rmSync(root, { recursive: true, force: true }));
  const write = (name: string, text: string): string => {
    mkdirSync(path.dirname(`${root}/${name}`), { recursive: true });
    writeFileSync(`${root}/${name}`, text);
    return `${root}/${name}`;
  };
  for (const [name, text] of Object.entries(files)) write(name, text);
  return { root, write };
}

/** A real Vite dev server over `root` with the devtools on, behind an HTTP server: its origin. */
async function serve(root: string): Promise<{ origin: string; vite: ViteDevServer }> {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  let vite: ViteDevServer;
  try {
    vite = await createServer({
      configFile: false,
      root,
      logLevel: 'silent',
      appType: 'custom',
      server: { middlewareMode: true, ws: false },
      optimizeDeps: { noDiscovery: true },
      plugins: [neoSyringePlugin.vite({ devtools: true })],
    });
  } finally {
    log.mockRestore();
  }
  const host = http.createServer(vite.middlewares);
  await new Promise<void>((resolve) => host.listen(0, '127.0.0.1', () => resolve()));
  const address = host.address();
  if (address === null || typeof address === 'string') throw new Error('no port');
  closers.push(async () => {
    await vite.close();
    host.closeAllConnections();
    await new Promise<void>((resolve) => host.close(() => resolve()));
  });
  return { origin: `http://127.0.0.1:${address.port}`, vite };
}

const IMPORT = "import { defineBuilderConfig } from '@djodjonx/neosyringe';\n";
const container = (name: string, service: string): string =>
  `${IMPORT}export class ${service} {}\nexport const ${name} = defineBuilderConfig({ injections: [{ token: ${service} }] });\n`;

describe('the devtools of a live dev server', () => {
  it('every container, deno.json', async () => {
    const { root, write } = folder({ 'deno.json': '{}' });
    const neo = write('node_modules/@djodjonx/neosyringe/index.d.ts', 'export declare function defineBuilderConfig<T>(config: T): T;\n');
    write('node_modules/@djodjonx/neosyringe/package.json', JSON.stringify({ name: '@djodjonx/neosyringe', version: '1.0.0', types: 'index.d.ts' }));
    const files = [write('first.ts', container('first', 'One')), write('second.ts', container('second', 'Two'))];
    deno.modules = files.map((file) => ({
      kind: 'esm',
      specifier: pathToFileURL(file).href,
      dependencies: [{ specifier: '@djodjonx/neosyringe', code: { specifier: pathToFileURL(neo).href } }],
    }));
    const { origin } = await serve(root);

    const answer = await fetch(`${origin}/__neosyringe/data.json`);
    const graphs = (await answer.json()) as { exportedVariableName?: string; sourceFileName?: string }[];

    expect(graphs.map((graph) => [graph.exportedVariableName, graph.sourceFileName]).sort()).toEqual([['first', 'first.ts'], ['second', 'second.ts']]);
  });
});
