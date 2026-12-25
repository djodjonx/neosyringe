import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { removeTree } from './helpers/remove-tree';

// The tsc setup of the documentation patches `node_modules/typescript` with ts-patch. A patched compiler runs the program
// transformers of `compilerOptions.plugins` in every `createProgram`, the ones of the tools and of the editor included.
// Each tool must still read the source, not the code the transformer generates. Needs `pnpm build`.

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const fromPlugin = createRequire(path.join(REPO, 'packages/unplugin/package.json'));
const MINUTE = 60_000;
const COPIED = { neosyringe: 'neosyringe', cli: 'neosyringe-cli', core: 'neosyringe-core', ui: 'neosyringe-ui', unplugin: 'neosyringe-plugin', lsp: 'neosyringe-lsp' };
const LINKED = ['unplugin', '@jridgewell/trace-mapping', 'esbuild', 'vite'];

const TRANSFORMER = { transform: '@djodjonx/neosyringe-plugin/transformer', transformProgram: true };
const SOURCES = {
  'types.ts': `export interface IdSource { next(): string }
export interface AppConfig { url: string }
`,
  'greeter.ts': `import type { AppConfig, IdSource } from './types.js';
export class Greeter {
  constructor(private readonly ids: IdSource, private readonly config: AppConfig) {}
  hello(): string { return this.ids.next() + this.config.url; }
}
`,
  'container.ts': `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
import { Greeter } from './greeter.js';
import type { AppConfig, IdSource } from './types.js';
export const container = defineBuilderConfig({ name: 'App', injections: [
  { token: useInterface<IdSource>(), useFactory: true, dependencies: [], provider: () => ({ next: () => 'id' }) },
  { token: useInterface<AppConfig>(), useValue: { url: '/api' } },
  { token: Greeter },
] });
`,
  'main.ts': `import { container } from './container.js';
import { Greeter } from './greeter.js';
console.log(container.resolve(Greeter).hello());
`,
};

let sandbox = '';
let patched = '';
let plain = '';

/** An app folder beside copies of the built packages and its own `typescript`: the tools resolve the compiler of the app. */
function workspace(name: string, patch: boolean): string {
  const root = path.join(sandbox, name);
  const modules = path.join(root, 'node_modules');
  for (const [folder, target] of Object.entries(COPIED)) {
    const source = path.join(REPO, 'packages', folder);
    if (!existsSync(path.join(source, 'dist'))) throw new Error(`packages/${folder}/dist is missing: run \`pnpm build\` before this test.`);
    for (const entry of ['package.json', 'dist']) cpSync(path.join(source, entry), path.join(modules, '@djodjonx', target, entry), { recursive: true });
  }
  for (const linked of LINKED) {
    mkdirSync(path.dirname(path.join(modules, linked)), { recursive: true });
    symlinkSync(realpathSync(path.join(REPO, 'packages/unplugin/node_modules', linked)), path.join(modules, linked), 'junction');
  }
  cpSync(realpathSync(path.join(REPO, 'node_modules/typescript')), path.join(modules, 'typescript'), { recursive: true });
  if (patch) {
    const ran = spawnSync(process.execPath, [fromPlugin.resolve('ts-patch/bin/ts-patch.js'), 'install', '-s', '-d', root], {
      cwd: root, encoding: 'utf8', env: { ...process.env, TSP_CACHE_DIR: path.join(sandbox, 'tsp-cache') },
    });
    expect(readFileSync(path.join(modules, 'typescript/lib/typescript.js'), 'utf8').startsWith('/// tsp-module:'), ran.stdout + ran.stderr).toBe(true);
  }
  return root;
}

let apps = 0;

interface AppParts {
  /** `plugins` of the tsconfig; those of the tsc and editor pages without it. */
  plugins?: readonly object[];
  options?: Record<string, unknown>;
  /** Files beside the ones of SOURCES, by path from the app. */
  files?: Record<string, string>;
}

/** A new app in a workspace. */
function app(root: string, { plugins = [{ name: '@djodjonx/neosyringe-lsp' }, TRANSFORMER], options = {}, files = {} }: AppParts = {}): string {
  const dir = path.join(root, `app-${apps++}`);
  const write = (name: string, text: string): void => {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    writeFileSync(path.join(dir, name), text);
  };
  write('package.json', JSON.stringify({ name: 'app', type: 'module' }));
  write('tsconfig.json', JSON.stringify({
    compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'bundler', rootDir: 'src', outDir: 'dist', strict: true, skipLibCheck: true, types: [], lib: ['ES2022', 'DOM'], plugins, ...options },
    include: ['src'],
  }));
  for (const [name, text] of Object.entries(SOURCES)) write(`src/${name}`, text);
  for (const [name, text] of Object.entries(files)) write(name, text);
  return dir;
}

function node(dir: string, ...args: string[]): { status: number | null; output: string } {
  const ran = spawnSync(process.execPath, args, { cwd: dir, encoding: 'utf8', timeout: MINUTE });
  return { status: ran.status, output: ran.stdout + ran.stderr };
}

const check = (dir: string, ...args: string[]): { status: number | null; output: string } =>
  node(dir, path.join(dir, '../node_modules/@djodjonx/neosyringe-cli/dist/index.mjs'), ...args);

/** An output without what differs between two runs: the folder of the app, the durations, the nonce and the time stamp of the graph page. */
const stable = (text: string): string =>
  // Both separators: on Windows the compiler prints a path with `/`, Node with `\`, and JSON doubles the last one.
  text.replace(/app-\d+/g, 'app').replace(/([\\/])patched(?=[\\/])/g, '$1plain')
    .replace(/\d+(\.\d+)? ?ms/g, 'N ms').replace(/nonce([-=]"?)[\w+/=]+/g, 'nonce$1N').replace(/>v\d+</g, '>vN<');

/** The file a run of the CLI wrote in the app. */
function writtenBy(dir: string, file: string, ...args: string[]): string {
  const ran = check(dir, ...args);
  expect(ran.status, ran.output).toBe(0);
  return stable(readFileSync(path.join(dir, file), 'utf8'));
}

beforeAll(() => {
  sandbox = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'patched-typescript-')));
  patched = workspace('patched', true);
  plain = workspace('plain', false);
}, 3 * MINUTE);

afterAll(async () => {
  if (sandbox !== '') await removeTree(sandbox);
});

describe('a project whose TypeScript is patched by ts-patch', () => {
  it.each([[], ['--json'], ['--mermaid'], ['--retention-report'], ['--explain', 'Greeter'], ['doctor']].map((args) => [args]))(
    'neosyringe-check %j prints what it prints on an unpatched TypeScript', { timeout: 2 * MINUTE }, (args) => {
      const expected = check(app(plain), ...args);
      expect(expected.status, expected.output).toBe(0);
      const ran = check(app(patched), ...args);
      expect(stable(ran.output)).toBe(stable(expected.output));
      expect(ran.status).toBe(0);
    });

  it('neosyringe-check --graph writes the page it writes on an unpatched TypeScript', { timeout: MINUTE }, () => {
    const pages = [plain, patched].map((root) => writtenBy(app(root), 'graph.html', '--graph', 'graph.html'));
    expect(pages[0]).toContain('Greeter');
    expect(pages[1]).toBe(pages[0]);
  });

  it('neosyringe-check --tokens-manifest writes the tokens it writes on an unpatched TypeScript', { timeout: MINUTE }, () => {
    const parts: AppParts = {
      options: { declaration: true, declarationDir: 'types' },
      files: {
        // The manifest refuses a token held inside an exported object: this container has none.
        'src/container.ts': "import { defineBuilderConfig } from '@djodjonx/neosyringe';\nexport class Clock {}\nexport const container = defineBuilderConfig({ injections: [{ token: Clock }] });\n",
        'src/main.ts': 'export {};\n',
        'src/tokens.ts': "import { useInterface } from '@djodjonx/neosyringe';\nimport type { IdSource } from './types';\nexport const IdToken = useInterface<IdSource>();\n",
        'types/tokens.d.ts': 'import type { IdSource } from \'./types\';\nexport declare const IdToken: import("@djodjonx/neosyringe").InterfaceToken<IdSource>;\n',
        'types/types.d.ts': 'export interface IdSource {\n    next(): string;\n}\n',
      },
    };
    const manifests = [plain, patched].map((root) => writtenBy(app(root, parts), 'out.json', '--tokens-manifest', 'out.json', '--contract-version', 'v1'));
    expect(manifests[0]).toContain('IdToken');
    expect(manifests[1]).toBe(manifests[0]);
  });

  it('neosyringe-check counts the container and runs no transformer of the project', { timeout: MINUTE }, () => {
    const loud = { 'loud.cjs': 'module.exports = () => { throw new Error("transformer of another tool"); };\n' };
    const ran = check(app(patched, { plugins: [TRANSFORMER, { transform: './loud.cjs', transformProgram: true }], files: loud }));
    expect(ran.output).not.toContain('transformer of another tool');
    expect(ran.output).toContain('1 container(s)');
    expect(ran.status).toBe(0);
  });

  it.each(['esbuild', 'vite'])('the %s plugin builds a program that runs', { timeout: 2 * MINUTE }, (host) => {
    const build = host === 'esbuild'
      ? `import { build } from 'esbuild';
await build({ entryPoints: ['src/main.ts'], bundle: true, format: 'esm', platform: 'node', outfile: 'dist/main.js', plugins: [neoSyringePlugin.esbuild()] });`
      : `import { build } from 'vite';
await build({ configFile: false, logLevel: 'error', build: { ssr: 'src/main.ts', outDir: 'dist' }, plugins: [neoSyringePlugin.vite()] });`;
    const dir = app(patched, { files: { 'build.mjs': `import { neoSyringePlugin } from '@djodjonx/neosyringe-plugin';\n${build}\n` } });
    const built = node(dir, 'build.mjs');
    expect(built.status, built.output).toBe(0);
    expect(node(dir, path.join('dist', readdirSync(path.join(dir, 'dist'))[0] ?? ''))).toEqual({ status: 0, output: 'id/api\n' });
  });

  it.each([[TRANSFORMER], [{ ...TRANSFORMER, project: 'tsconfig.analysis.json' }]])(
    'tsc builds a program that runs with the entry %j', { timeout: MINUTE }, (entry) => {
      // The tsconfig of the option lists the transformer too, with other keys: ts-patch takes the two entries for two transformers.
      const analysis = JSON.stringify({ extends: './tsconfig.json', compilerOptions: { plugins: [TRANSFORMER] } });
      const dir = app(patched, { plugins: [entry], files: { 'tsconfig.analysis.json': analysis } });
      expect(node(dir, path.join(patched, 'node_modules/typescript/bin/tsc'), '-p', '.')).toEqual({ status: 0, output: '' });
      expect(node(dir, 'dist/main.js')).toEqual({ status: 0, output: 'id/api\n' });
    });

  it('the editor reads the source: hover on the container, no false error, and the missing provider', { timeout: MINUTE }, async () => {
    const broken = SOURCES['container.ts'].replace("  { token: useInterface<AppConfig>(), useValue: { url: '/api' } },\n", '');
    const server = editor(patched);
    try {
      const valid = path.join(app(patched), 'src/container.ts');
      const missing = path.join(app(patched), 'src/container.ts');
      writeFileSync(missing, broken);
      expect(await server.hover(valid, 'container =')).toContain('const container');
      expect(await server.errors(valid)).toEqual([]);
      const errors = await server.errors(missing);
      expect(errors).toHaveLength(1);
      expect(errors[0]).toContain('NEO_MISSING_PROVIDER');
    } finally {
      await server.close();
    }
  });
});

interface Editor {
  hover(file: string, text: string): Promise<string>;
  errors(file: string): Promise<string[]>;
  close(): Promise<void>;
}

/** The TypeScript server of the workspace, as an editor runs it on "Use Workspace Version". */
function editor(root: string): Editor {
  const child = spawn(process.execPath, [path.join(root, 'node_modules/typescript/lib/tsserver.js'), '--disableAutomaticTypingAcquisition'], { cwd: root });
  const waiting = new Map<number, (body: unknown) => void>();
  let sequence = 0;
  let pending = '';
  child.stdout.on('data', (chunk: Buffer) => {
    const lines = (pending + chunk.toString()).split('\n');
    pending = lines.pop() ?? '';
    for (const line of lines.filter((text) => text.startsWith('{'))) {
      const message = JSON.parse(line) as { type: string; request_seq?: number; body?: unknown };
      if (message.type === 'response' && message.request_seq !== undefined) waiting.get(message.request_seq)?.(message.body);
    }
  });
  const send = (command: string, args: object): number => {
    sequence += 1;
    child.stdin.write(`${JSON.stringify({ seq: sequence, type: 'request', command, arguments: args })}\n`);
    return sequence;
  };
  const ask = <T>(command: string, args: object): Promise<T> => new Promise((resolve) => {
    waiting.set(send(command, args), (body) => { resolve(body as T); });
  });
  return {
    hover: async (file, text) => {
      send('open', { file });
      const before = readFileSync(file, 'utf8').split(text)[0]?.split('\n') ?? [];
      const body = await ask<{ displayString?: string } | undefined>('quickinfo', { file, line: before.length, offset: (before.at(-1) ?? '').length + 1 });
      return body?.displayString ?? 'no hover';
    },
    errors: async (file) => {
      send('open', { file });
      return (await ask<{ text: string }[]>('semanticDiagnosticsSync', { file })).map((diagnostic) => diagnostic.text);
    },
    close: () => new Promise((resolve) => {
      child.once('exit', () => { resolve(); });
      child.kill();
    }),
  };
}
