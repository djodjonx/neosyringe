import type { SpawnSyncReturns } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Analyzer } from '@djodjonx/neosyringe-core/analyzer';
import { analysisCounters } from '@djodjonx/neosyringe-core/testing';
import { createServer, type ViteDevServer } from 'vite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The devtools module imports @djodjonx/neosyringe-ui from dist. Follow src so the page needs no fresh UI build.
vi.mock('@djodjonx/neosyringe-ui', () => import('../../ui/src/index'));
import { createDevtoolsMiddleware } from '../src/devtools';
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

/** macOS and Windows can hold a tree with one handle or a folder at a time, as Linux does: there both ways are run. */
const PATHS: [string, boolean][] = process.platform === 'linux'
  ? [['a folder at a time', false]]
  : [['a tree at a time', true], ['a folder at a time', false]];

/** The way the next dev server watches a tree; the platform's own when a test does not say. */
let wholeTrees: boolean | undefined;

/** Says it to the devtools: the dev server is what they read it from. It comes before the plugin. */
const watching = (whole: boolean) => ({
  name: 'test:watching',
  enforce: 'pre' as const,
  configureServer: (server: object) => {
    Object.assign(server, { neoSyringeWatchesTrees: whole });
  },
});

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
      plugins: [...(wholeTrees === undefined ? [] : [watching(wholeTrees)]), neoSyringePlugin.vite({ devtools: true })],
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

interface Sent {
  projects: { containers: { name: string }[] }[];
  errors: { message: string }[];
}

/** The stream of an open page: `next` is what it is sent next, `undefined` once the server ended it. */
async function follow(origin: string): Promise<{ next: () => Promise<Sent | undefined>; leave: () => Promise<void> }> {
  const answer = await fetch(`${origin}/__neosyringe/events`);
  if (answer.body === null) throw new Error('no stream');
  const reader = (answer.body as ReadableStream<Uint8Array>).getReader();
  const decoder = new TextDecoder();
  let pending = '';
  const next = async (): Promise<Sent | undefined> => {
    while (!pending.includes('\n\n')) {
      const { value, done } = await reader.read();
      if (done) return undefined;
      pending += decoder.decode(value, { stream: true });
    }
    const end = pending.indexOf('\n\n');
    const event = pending.slice('data: '.length, end);
    pending = pending.slice(end + 2);
    return JSON.parse(event) as Sent;
  };
  return { next, leave: () => reader.cancel() };
}

const names = (sent: Sent | undefined): string[] => (sent?.projects[0]?.containers ?? []).map((one) => one.name).sort();

/** What the page is sent next, once it is: a test asserts on it, so a page that is sent nothing fails an assertion. */
function awaited(page: { next: () => Promise<Sent | undefined> }): () => Sent | undefined {
  let sent: Sent | undefined;
  void page.next().then((state) => {
    sent = state;
  }, () => {});
  return () => sent;
}

/** A project of a `tsconfig.json` in `app`, the Vite root, that also takes the files of the folder `shared` beside it. */
function twoFolders(): { root: string; write: (name: string, text: string) => string } {
  const paths = { '@djodjonx/neosyringe': [fileURLToPath(new URL('../../neosyringe/src/index.ts', import.meta.url))] };
  const { root, write } = folder({
    'app/tsconfig.json': JSON.stringify({ compilerOptions: { strict: true, types: [], paths }, include: ['*.ts', '../shared/*.ts'] }),
    'app/first.ts': container('first', 'One'),
    'shared/kept.ts': container('kept', 'Two'),
  });
  return { root: `${root}/app`, write: (name, text) => write(`app/${name}`, text) };
}

describe('the devtools of a live dev server', () => {
  describe.each(PATHS)('outside the root, %s', (_, whole) => {
    beforeEach(() => {
      wholeTrees = whole;
    });
    afterEach(() => {
      wholeTrees = undefined;
    });

    it('an open page is sent each change, outside the root too, and nothing after it left', async () => {
      const { root, write } = twoFolders();
      const { origin, vite } = await serve(root);
      const idle = vite.watcher.listenerCount('change');
      const page = await follow(origin);
      expect(names(await page.next())).toEqual(['first', 'kept']);

      // The first save may be read by the follow-up of the connection: only the watcher can report the second.
      write('../shared/kept.ts', container('renamed', 'Two'));
      expect(names(await page.next())).toEqual(['first', 'renamed']);
      let sent: Sent | undefined;
      const received = page.next().then((state) => {
        sent = state;
      }, () => {});
      await vi.waitFor(() => {
        if (sent === undefined) write('../shared/kept.ts', container('again', 'Two'));
        expect(names(sent)).toEqual(['again', 'first']);
      }, { timeout: 10_000, interval: 500 });
      await received;
      await page.leave();
      await vi.waitFor(() => expect(vite.watcher.listenerCount('change')).toBe(idle), { timeout: 10_000 });
    }, 30_000);

    it('a closed server ends the stream and tells the page to stop', async () => {
      const { root } = twoFolders();
      const { origin, vite } = await serve(root);
      const page = await follow(origin);
      await page.next();

      await vite.close();

      let ended = false;
      void (async () => {
        while ((await page.next()) !== undefined);
        ended = true;
      })().catch(() => {});
      await vi.waitFor(() => expect(ended).toBe(true), { timeout: 10_000 });
      expect((await fetch(`${origin}/__neosyringe/events`)).status).toBe(204);
    }, 30_000);

    it('a project above the root is read with what its transforms refuse, and followed', async () => {
      const paths = { '@djodjonx/neosyringe': [fileURLToPath(new URL('../../neosyringe/src/index.ts', import.meta.url))] };
      const call = "import { useInterface } from '@djodjonx/neosyringe';\nexport const token = useInterface<{ a: string }>();\n";
      const { root, write } = folder({
        // Read as TypeScript reads it: comments, trailing commas, and a base named without its extension.
        'tsconfig.json': '// the whole repository\n{ "extends": "./base", "include": ["**/*.ts", "**/*.mts", "gone/*.ts",], "exclude": ["**/generated"], }',
        'lib/generated/made.ts': container('made', 'Made'),
        'base.json': JSON.stringify({ compilerOptions: { strict: true, types: [], paths } }),
        'app/first.ts': container('first', 'One'),
        'lib/call.ts': call,
        'lib/other.mts': container('other', 'Two'),
      });
      const { origin } = await serve(`${root}/app`);
      const page = await follow(origin);

      const first = await page.next();

      expect(first?.errors.map((error) => error.message.split(':')[0]).sort()).toEqual(['NEO_TOKEN_UNSUPPORTED', '[NeoSyringe] .mts is not supported']);
      const next = awaited(page);
      write('lib/new/added.ts', container('added', 'Three'));
      await vi.waitFor(() => expect(names(next())).toEqual(['added', 'first', 'other']), { timeout: 20_000 });
      await page.leave();
    }, 30_000);

    it('a configuration without its base is followed until the base is there', async () => {
      const paths = { '@djodjonx/neosyringe': [fileURLToPath(new URL('../../neosyringe/src/index.ts', import.meta.url))] };
      const { root, write } = folder({
        'app/tsconfig.json': JSON.stringify({ extends: '../base.json', include: ['*.ts'] }),
        'app/first.ts': container('first', 'One'),
      });
      const { origin } = await serve(`${root}/app`);
      const page = await follow(origin);
      expect((await page.next())?.errors.map((error) => error.message)).toEqual([expect.stringContaining("'../base.json'")]);

      const next = awaited(page);
      write('base.json', JSON.stringify({ compilerOptions: { strict: true, types: [], paths } }));

      await vi.waitFor(() => expect([names(next()), next()?.errors]).toEqual([['first'], []]), { timeout: 20_000 });
      await page.leave();
    }, 30_000);
  });

  /** A project of `count` containers, each the child of the one it imports, and `more` beside them. */
  function chained(count: number, more: Readonly<Record<string, string>> = {}): string {
    const paths = { '@djodjonx/neosyringe': [fileURLToPath(new URL('../../neosyringe/src/index.ts', import.meta.url))] };
    const files: Record<string, string> = {
      'tsconfig.json': JSON.stringify({ compilerOptions: { strict: true, types: [], paths }, include: ['*.ts'] }),
      'c0.ts': container('c0', 'S0'),
      ...more,
    };
    for (let n = 1; n < count; n += 1) {
      files[`c${n}.ts`] = `${IMPORT}import { c${n - 1} } from './c${n - 1}';\nexport class S${n} {}\n`
        + `export const c${n} = defineBuilderConfig({ useContainer: c${n - 1}, injections: [{ token: S${n} }] });\n`;
    }
    return folder(files).root;
  }

  /** `data.json` of `root`, and how many times the analyzer collected its containers to answer. */
  async function collected(root: string): Promise<{ containers: string[]; errors: string[]; collections: number }> {
    const { origin } = await serve(root);
    const before = analysisCounters().collections;
    const graphs = (await (await fetch(`${origin}/__neosyringe/data.json`)).json()) as { exportedVariableName?: string; diagnostics?: { file: string }[] }[];
    return {
      containers: graphs.flatMap((graph) => graph.exportedVariableName ?? []).sort(),
      errors: graphs.flatMap((graph) => graph.diagnostics ?? []).map((error) => error.file),
      collections: analysisCounters().collections - before,
    };
  }

  const EIGHT = ['c0', 'c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7'];

  it('containers that import each other are collected once for a reading', async () => {
    expect(await collected(chained(8))).toEqual({ containers: EIGHT, errors: [], collections: 1 });
  });

  it('a container with no graph costs one more collection, not one per file', async () => {
    const noGraph = `${IMPORT}export class Held {}\nexport function build() { return defineBuilderConfig({ injections: [{ token: Held }] }); }\n`;

    expect(await collected(chained(8, { 'bad.ts': noGraph }))).toEqual({ containers: EIGHT, errors: ['bad.ts'], collections: 2 });
  });

  /** A file whose transform refuses it outright, and whose container gives no graph. */
  const REFUSED_OUTRIGHT = "import * as neo from '@djodjonx/neosyringe';\nimport { defineBuilderConfig } from '@djodjonx/neosyringe';\n"
    + 'export class Held {}\ndeclare const key: \'useInterface\';\nexport const token = neo[key]();\n'
    + 'export function build() { return defineBuilderConfig({ injections: [{ token: Held }] }); }\n';

  it('a file its transform refuses outright, with a container the analysis cannot read, is its error beside the others', async () => {
    const { containers, errors } = await collected(chained(3, { 'bad.ts': REFUSED_OUTRIGHT }));

    expect({ containers, errors: [...new Set(errors)] }).toEqual({ containers: ['c0', 'c1', 'c2'], errors: ['bad.ts'] });
  });

  it('a file refused outright says what its transform says, once however many files import it', async () => {
    const dependent = (name: string): string => `${IMPORT}import { Held } from './bad';\nexport const ${name} = defineBuilderConfig({ injections: [{ token: Held }] });\n`;
    const { origin } = await serve(chained(3, { 'bad.ts': REFUSED_OUTRIGHT, 'left.ts': dependent('left'), 'right.ts': dependent('right') }));

    const graphs = (await (await fetch(`${origin}/__neosyringe/data.json`)).json()) as { diagnostics?: { message: string }[] }[];

    expect(graphs.flatMap((graph) => graph.diagnostics ?? []).map((error) => error.message)).toEqual([
      expect.stringContaining('must be assigned to a variable'),
      expect.stringContaining('non-analysable config form at bad.ts:5:22'),
    ]);
  });

  it('a failure that names no file: each file is read with what it imports', async () => {
    // The analyzer is a dependency: no source makes it throw without a place today.
    const thrown = vi.spyOn(Analyzer.prototype, 'extractAll').mockImplementationOnce(() => {
      throw new Error('no place');
    });
    closers.push(() => thrown.mockRestore());

    const { containers, errors } = await collected(chained(3));

    expect({ containers, errors }).toEqual({ containers: ['c0', 'c1', 'c2'], errors: [] });
  });

  it('a message names a path from the root only at a folder boundary', () => {
    const root = '/work/my projects/app';
    const message = [
      `'${root}-shared/tsconfig.json'`,
      `${root}/a.ts`,
      "'/work/my projects/base.json'",
      "'/opt/lib/x.json'",
      `in ${root}.`,
      'see https://example.com/a/b',
    ].join('\n');
    const diagnostics = [{ severity: 'error' as const, message, file: `${root}/a.ts`, line: 1, column: 1, type: 'unsupported' as const }];
    let body = '';
    const answer = { setHeader: () => {}, end: (text: string) => {
      body = text;
    } };

    createDevtoolsMiddleware(() => [{ containerId: 'diagnostics', nodes: [], roots: [], diagnostics }], root)(
      { url: '/__neosyringe/data.json' } as http.IncomingMessage,
      answer as unknown as http.ServerResponse,
      () => {},
    );

    expect((JSON.parse(body) as { diagnostics: { message: string }[] }[])[0]?.diagnostics[0]?.message.split('\n')).toEqual([
      "'../app-shared/tsconfig.json'",
      'a.ts',
      "'../base.json'",
      "'../../../opt/lib/x.json'",
      'in ..',
      'see https://example.com/a/b',
    ]);
  });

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
