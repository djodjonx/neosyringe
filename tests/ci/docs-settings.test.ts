import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { placeArchives } from './helpers/archives';
import {
  EDITOR_PAGE, HOW_IT_WORKS_PAGE, ROOT, editorPlugins, initOptionsOf, neovimBlocks, readPage, referencesSentences, startLanguageServer,
  transformerEntries, type LanguageServer,
} from './helpers/docs-settings';
import { attemptsFor, forcedInstaller, installWorkspace } from './helpers/workspace-install';

// #587: the editor and transformer settings work when they are copied. Every setting is read from the pages, never from a
// copy: the packed packages are installed in a scratch workspace, and the settings run there. No Neovim in the CI: the test
// starts the server its `ts_ls` configuration starts, with the `init_options` of the page.

const TEST_TIMEOUT = 180_000;
const ANSWER = '[LOG] Creating user: John Doe';
const PUBLIC = ['neosyringe', 'core', 'ui', 'unplugin', 'lsp'];
const ARCHIVES: Record<string, string> = {
  '@djodjonx/neosyringe': 'djodjonx-neosyringe-0',
  '@djodjonx/neosyringe-core': 'djodjonx-neosyringe-core-',
  '@djodjonx/neosyringe-ui': 'djodjonx-neosyringe-ui-',
  '@djodjonx/neosyringe-plugin': 'djodjonx-neosyringe-plugin-',
  '@djodjonx/neosyringe-lsp': 'djodjonx-neosyringe-lsp-',
};
/** A missing provider, and one plain type error: the publish that shows it is one that ran the semantic check. */
const SOURCE = [
  "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
  'class Logger {}',
  'class UserService { constructor(logger: Logger) { void logger; } }',
  'export const container = defineBuilderConfig({ injections: [{ token: UserService }] });',
  "export const plain: number = 'plain';",
  '',
].join('\n');

const isMissingProvider = (diagnostic: { message: string }): boolean => diagnostic.message.startsWith('[NeoSyringe] NEO_MISSING_PROVIDER');
const isPlainError = (diagnostic: { code?: number | string }): boolean => diagnostic.code === 2322;

let workspace = '';
let servers: LanguageServer[] = [];

afterEach(() => {
  for (const server of servers) server.close();
  servers = [];
});

afterAll(() => {
  if (workspace !== '') rmSync(workspace, { recursive: true, force: true });
});

function write(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

function run(args: readonly string[], cwd: string, extra: NodeJS.ProcessEnv = {}): { status: number | null; output: string } {
  // Not `production`: it forces `debug` off.
  const env: NodeJS.ProcessEnv = { ...process.env, TSP_CACHE_DIR: path.join(workspace, '.tsp-cache') };
  delete env.NODE_ENV;
  Object.assign(env, extra);
  const ran = spawnSync(process.execPath, args, { cwd, encoding: 'utf8', env, maxBuffer: 64 * 1024 * 1024 });
  return { status: ran.status, output: `${ran.stdout}${ran.stderr}` };
}

const linked = (name: string): string => realpathSync(path.join(ROOT, 'packages/unplugin/node_modules', name));

/** The workspace of the packed packages. Its `typescript` is a copy of the repository's, patched by ts-patch. */
function install(): string {
  if (workspace !== '') return workspace;
  workspace = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-docs-settings-')));
  const typescript = path.join(workspace, 'toolchain/typescript');
  cpSync(path.join(ROOT, 'node_modules/typescript'), typescript, { recursive: true, dereference: true });
  const patched = run([path.join(linked('ts-patch'), 'bin/ts-patch.js'), 'install', '-s', '--no-cache', '--dir', typescript], workspace);
  expect(patched.status, `ts-patch install\n${patched.output}`).toBe(0);
  const archives = path.join(workspace, 'archives');
  mkdirSync(archives);
  placeArchives(archives, process.env.NEOSYRINGE_CANDIDATE, ROOT, PUBLIC);
  const files = readdirSync(archives);
  installWorkspace(
    {
      dir: workspace,
      archives: Object.fromEntries(Object.entries(ARCHIVES).map(([name, prefix]) => [name, path.join(archives, files.find((file) => file.startsWith(prefix)) ?? prefix)])),
      linked: { typescript, 'ts-patch': linked('ts-patch') },
      workspaces: ['projects/*'],
    },
    attemptsFor(forcedInstaller(process.env.NEOSYRINGE_WORKSPACE_INSTALLER)),
  );
  return workspace;
}

/** A project of one broken container, with its own unpatched TypeScript, as the editor of a reader has. */
function editorProject(name: string, configs: Record<string, unknown>): string {
  const project = path.join(install(), 'projects', name);
  cpSync(path.join(ROOT, 'node_modules/typescript'), path.join(project, 'node_modules/typescript'), { recursive: true, dereference: true });
  write(path.join(project, 'src/main.ts'), SOURCE);
  for (const [file, config] of Object.entries(configs)) write(path.join(project, file), JSON.stringify(config, null, 2));
  return project;
}

/** The server of `project`, started with `initializationOptions`: `initialize` must be answered without error. */
async function serverOf(project: string, initializationOptions: Record<string, unknown>): Promise<LanguageServer> {
  const server = startLanguageServer(project);
  servers.push(server);
  const answer = await server.initialize(initializationOptions);
  expect(answer.error, 'initialize').toBeUndefined();
  return server;
}

/** The `tsconfig*.json` files of the React template of Vite, parsed: they hold comments. */
function reactTemplate(): Record<string, Record<string, unknown>> {
  const folder = path.join(ROOT, 'tests/templates/pinned/react-ts');
  return Object.fromEntries(
    readdirSync(folder)
      .filter((file) => /^tsconfig.*\.json$/.test(file))
      .map((file) => [file, ts.parseConfigFileTextToJson(file, readFileSync(path.join(folder, file), 'utf8')).config as Record<string, unknown>]),
  );
}

/** A copy of the tsc example whose transformer entry is `value`, with no Node types, built by the patched `tsc`. */
function builtExample(name: string, value: Record<string, unknown>): { project: string; status: number | null; output: string } {
  const ws = install();
  const project = path.join(ws, 'projects', name);
  cpSync(path.join(ROOT, 'examples/setup/tsc'), project, { recursive: true, filter: (source) => path.basename(source) !== 'node_modules' });
  const config = JSON.parse(readFileSync(path.join(project, 'tsconfig.json'), 'utf8')) as { compilerOptions: { types: string[]; plugins: unknown[] } };
  config.compilerOptions.plugins = [value];
  config.compilerOptions.types = [];
  writeFileSync(path.join(project, 'tsconfig.json'), JSON.stringify(config, null, 2));
  return { project, ...run([path.join(ws, 'toolchain/typescript/bin/tsc'), '-p', 'tsconfig.json'], project) };
}

/** `_graph` and `_dependencyGraph` of the built container of `project`, read with `env`. */
function debugLists(project: string, label: string, env: NodeJS.ProcessEnv = {}): [string[], { token: string }[]] {
  const script = "const { container } = require('./dist/container.js'); process.stdout.write(JSON.stringify([container._graph, container._dependencyGraph]))";
  const read = run(['-e', script], project, env);
  expect(read.status, `${label}: _graph\n${read.output}`).toBe(0);
  return JSON.parse(read.output) as [string[], { token: string }[]];
}

/** The names of the tokens, without the hash of their ids, sorted. */
const namesOf = (ids: readonly string[]): string[] => ids.map((id) => id.replace(/_[^_]+$/, '')).sort();

describe('the settings of the docs, run (#587)', () => {
  it('the Neovim setting of the editor page starts the server and shows NEO_MISSING_PROVIDER', async () => {
    const page = readPage(EDITOR_PAGE);
    const blocks = neovimBlocks(page);
    expect(blocks, 'the lua block of the Neovim item').toHaveLength(1);
    const project = editorProject('neovim', {
      'tsconfig.json': {
        compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'bundler', strict: true, noEmit: true, plugins: editorPlugins(page) },
        include: ['src'],
      },
    });
    const server = await serverOf(project, { hostInfo: 'neovim', ...initOptionsOf(blocks[0] ?? '') });
    const diagnostics = await server.diagnosticsOf('src/main.ts', isMissingProvider);
    expect(diagnostics.filter(isMissingProvider)).toHaveLength(1);
  }, TEST_TIMEOUT);

  it('the plugin entry shows the error in the file the editor page names and nothing in the root', async () => {
    const page = readPage(EDITOR_PAGE);
    const named = referencesSentences(page).flatMap((sentence) => [...sentence.matchAll(/`(tsconfig\.[\w-]+\.json)`/g)].map((match) => match[1] ?? ''));
    expect(named, 'the page names the file of a references root').toHaveLength(1);
    const file = named[0] ?? '';
    const plugins = editorPlugins(page);
    const template = reactTemplate();
    expect(template['tsconfig.json'], 'the root of the template only lists references').toMatchObject({ files: [] });
    expect(Object.keys(template)).toContain(file);

    /** The template with the plugin entry in `target`. */
    const withEntryIn = (target: string): Record<string, unknown> => {
      const config = template[target] ?? {};
      return { ...template, [target]: { ...config, compilerOptions: { ...(config.compilerOptions as object), plugins } } };
    };
    const shown = await serverOf(editorProject('references-named', withEntryIn(file)), {});
    expect((await shown.diagnosticsOf('src/main.ts', isMissingProvider)).filter(isMissingProvider)).toHaveLength(1);

    const silent = await serverOf(editorProject('references-root', withEntryIn('tsconfig.json')), {});
    const diagnostics = await silent.diagnosticsOf('src/main.ts', isPlainError);
    expect(diagnostics.filter((diagnostic) => diagnostic.message.includes('[NeoSyringe]'))).toEqual([]);
  }, TEST_TIMEOUT);

  it('each transformer entry of the pages builds with tsc with no Node types and runs', () => {
    const entries = transformerEntries();
    expect(entries.length, 'the entries found').toBeGreaterThanOrEqual(6);
    expect(entries.filter((entry) => entry.file === HOW_IT_WORKS_PAGE && entry.value.debug === true), 'the debug entry of the page').toHaveLength(1);
    const distinct = [...new Map(entries.map((entry) => [JSON.stringify(Object.entries(entry.value).sort(([a], [b]) => a.localeCompare(b))), entry])).values()];

    for (const [index, { file, value }] of distinct.entries()) {
      const label = `${file}: ${JSON.stringify(value)}`;
      const built = builtExample(`tsc-${index}`, value);
      expect(built.status, `${label}: tsc\n${built.output}`).toBe(0);
      const started = run(['dist/main.js'], built.project);
      expect(started.status, `${label}: run\n${started.output}`).toBe(0);
      expect(started.output, label).toContain(ANSWER);
      if (value.debug === true) {
        const [graph] = debugLists(built.project, label);
        expect(namesOf(graph), `${label}: _graph`).toEqual(['ILogger', 'UserService']);
      }
    }
    expect(readPage(HOW_IT_WORKS_PAGE), 'the page asks for no Node types').not.toContain('@types/node');
  }, TEST_TIMEOUT);

  it('the debug build of the tsc example lists no token in production', () => {
    const entry = transformerEntries().find(({ file, value }) => file === HOW_IT_WORKS_PAGE && value.debug === true);
    const built = builtExample('tsc-production', entry?.value ?? {});
    expect(built.status, `tsc\n${built.output}`).toBe(0);
    const [graph, dependencyGraph] = debugLists(built.project, 'not production');
    expect(namesOf(graph), '_graph').toEqual(['ILogger', 'UserService']);
    expect(namesOf(dependencyGraph.map((edge) => edge.token)), '_dependencyGraph').toEqual(['ILogger', 'UserService']);
    expect(debugLists(built.project, 'production', { NODE_ENV: 'production' })).toEqual([[], []]);
  }, TEST_TIMEOUT);
});
