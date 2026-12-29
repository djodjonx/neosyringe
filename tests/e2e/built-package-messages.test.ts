import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

/** A published token constant from the producer to the run, and two pages of the documentation. Needs `pnpm build`. */

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const tsc = path.join(repoRoot, 'node_modules/typescript/bin/tsc');
const cli = path.join(repoRoot, 'packages/cli/dist/index.mjs');
// The built plugin, and esbuild, which is its dependency and not one of the root.
const pluginRequire = createRequire(path.join(repoRoot, 'packages/unplugin/package.json'));
const { neoSyringePlugin } = pluginRequire('./dist/index.cjs') as { neoSyringePlugin: { esbuild(options: { project: string }): object } };
const esbuild = pluginRequire('esbuild') as {
  build(options: object): Promise<{ outputFiles: { text: string }[] }>;
};
const scratch: string[] = [];
const TIMEOUT = 90_000;

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function write(root: string, files: Record<string, string>): void {
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(root, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
}

function folder(name: string): string {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), `neosyringe-${name}-`)));
  scratch.push(root);
  mkdirSync(path.join(root, 'node_modules/@djodjonx'), { recursive: true });
  symlinkSync(path.join(repoRoot, 'packages/neosyringe'), path.join(root, 'node_modules/@djodjonx/neosyringe'), 'junction');
  return root;
}

const COMPILER = { target: 'ES2022', module: 'ESNext', moduleResolution: 'bundler', strict: true, skipLibCheck: true, types: [] };

function compile(project: string): string {
  const ran = spawnSync(process.execPath, [tsc, '-p', path.join(project, 'tsconfig.json')], { cwd: project, encoding: 'utf8' });
  return `${ran.stdout}${ran.stderr}`;
}

async function bundle(root: string, entry: string, outfile?: string): Promise<string> {
  const built = await esbuild.build({
    entryPoints: [path.join(root, entry)], bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'silent',
    plugins: [neoSyringePlugin.esbuild({ project: path.join(root, 'tsconfig.json') })],
  });
  const text = built.outputFiles[0]!.text;
  if (outfile) write(root, { [outfile]: text });
  return text;
}

async function answerOf(root: string, entry: string): Promise<unknown> {
  try {
    const code = await bundle(root, entry);
    const loaded = await import(/* @vite-ignore */ `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`) as { answer: unknown };
    return loaded.answer;
  } catch (error) {
    return `error: ${error instanceof Error ? error.message : String(error)}`;
  }
}

/** `@acme/tokens` as it is published: its declarations, its compiled JavaScript and its manifest. */
async function producer(): Promise<string> {
  const root = folder('built-producer');
  write(root, {
    'package.json': JSON.stringify({
      name: '@acme/tokens', version: '1.0.0', type: 'module',
      exports: { '.': { types: './dist/index.d.ts', default: './dist/index.js' } },
      peerDependencies: { '@djodjonx/neosyringe': '*' },
      neosyringe: { tokensManifest: './dist/tokens-manifest.json' },
    }),
    'tsconfig.json': JSON.stringify({
      compilerOptions: { ...COMPILER, declaration: true, emitDeclarationOnly: true, rootDir: 'src', outDir: 'dist' },
      include: ['src'],
    }),
    'src/index.ts': `import { useInterface } from '@djodjonx/neosyringe';
export interface User { id: string }
export interface Admin { level: number }
export interface Named { id: string }
export const UserToken = useInterface<User>();
export const AdminToken = useInterface<Admin>();
export const NamedToken = useInterface<Named>();
`,
  });
  const out = compile(root);
  if (out !== '') throw new Error(`tsc failed\n${out}`);
  await bundle(root, 'src/index.ts', 'dist/index.js');
  const listed = spawnSync(process.execPath, [cli, '--tokens-manifest', path.join(root, 'dist/tokens-manifest.json'), '--contract-version', 'v1', '--allow-empty'], { cwd: root, encoding: 'utf8' });
  if (listed.status !== 0) throw new Error(`neosyringe-check failed\n${listed.stdout}\n${listed.stderr}`);
  return root;
}

function section(page: string, title: string): string {
  const text = readFileSync(path.join(repoRoot, page), 'utf8');
  const start = text.indexOf(`\n## ${title}\n`);
  const end = text.indexOf('\n## ', start + 4);
  return text.slice(start, end);
}

describe('a published token constant and two documentation pages', { timeout: TIMEOUT }, () => {
  it('A3 tsc, esbuild', async () => {
    const published = await producer();
    const app = folder('built-consumer');
    mkdirSync(path.join(app, 'node_modules/@acme'), { recursive: true });
    symlinkSync(published, path.join(app, 'node_modules/@acme/tokens'), 'junction');
    write(app, {
      'package.json': JSON.stringify({ name: '@acme/app', version: '1.0.0', type: 'module' }),
      // The link is kept, so the producer is read through node_modules, as an installed package is.
      'tsconfig.json': JSON.stringify({ compilerOptions: { ...COMPILER, noEmit: true, preserveSymlinks: true }, include: ['src'] }),
      'src/main.ts': `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
import { AdminToken, NamedToken, UserToken, type User } from '@acme/tokens';
interface Account { id: string }
class Impl implements User { readonly id: string = 'user'; }
class Needs { constructor(readonly user: User) {} }
const container = defineBuilderConfig({ injections: [
  { token: UserToken, provider: Impl },
  { token: AdminToken, useValue: { level: 3 } },
  { token: useInterface<Account>(), useExisting: UserToken },
  { token: NamedToken, useExisting: Impl },
  { token: Impl },
  { token: Needs },
] });
export const answer: unknown[] = [
  container.resolve(UserToken).id,
  container.resolve(AdminToken).level,
  container.resolve(useInterface<Account>()).id,
  container.resolve(NamedToken) === container.resolve(Impl),
  container.resolve(Needs).user === container.resolve(useInterface<User>()),
];
`,
    });
    expect({ tsc: compile(app), answer: await answerOf(app, 'src/main.ts') }).toEqual({ tsc: '', answer: ['user', 3, 'user', true, true] });
  });

  it('A8 sample', async () => {
    const sample = /```ts\n([\s\S]*?)```/.exec(section('docs/api/errors.md', 'NEO_SCOPE_PARENT_DESTROYED'))![1]!;
    const app = folder('built-sample');
    write(app, {
      'tsconfig.json': JSON.stringify({ compilerOptions: COMPILER, include: ['src'] }),
      'src/main.ts': `import { defineBuilderConfig } from '@djodjonx/neosyringe';
class Logger {}
const parent = defineBuilderConfig({ name: 'Parent', injections: [{ token: Logger }] });
const child = defineBuilderConfig({ name: 'Child', useContainer: parent, injections: [] });
let thrown = 'nothing';
try {
${sample}
} catch (error) {
  thrown = error instanceof Error ? error.message : String(error);
}
export const answer = thrown;
`,
    });
    expect(await answerOf(app, 'src/main.ts')).toContain('NEO_SCOPE_PARENT_DESTROYED');
  });

  it('A9 link', () => {
    const page = readFileSync(path.join(repoRoot, 'docs/tools/editor.md'), 'utf8');
    const line = page.split('\n').find((text) => text.includes('one analysis per TypeScript project'));
    expect(line).toBeDefined();
    expect(line).not.toContain('/guide/monorepos');
  });
});
