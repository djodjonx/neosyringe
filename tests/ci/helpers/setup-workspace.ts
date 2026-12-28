import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect } from 'vitest';
import { placeArchives } from './archives';
import { attemptsFor, forcedInstaller, installWorkspace, type WorkspaceInput } from './workspace-install';

// What the tests that follow a page share (setup-examples, shared-tokens-page): a scratch workspace of the packed packages and
// the linked toolchains of this repository, and the readers of what a page shows.

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const PUBLIC = ['neosyringe', 'core', 'ui', 'cli', 'unplugin'];
export const BUILD_TIMEOUT = 120_000;

/**
 * The job `TypeScript 7.1` names the binding the projects must read with. For `typescript-native` they get the 7.1.2 package of core
 * as their `typescript`; the tsc project then builds with `npm run build:ts7`, with no ts-patch. Its ts-patch build on the
 * repository's own compiler (6.0.3 in that job) is the project of the test of the two toolchains.
 */
export const EXPECTED_BINDING = process.env.NEOSYRINGE_EXPECT_BINDING;
export const NATIVE = EXPECTED_BINDING === 'typescript-native';

// ---------------------------------------------------------------- what a page shows

/** The targets of the `<<<` lines of a page, with the `{lang}` and `#region` suffixes dropped. */
export function includesOf(markdown: string): string[] {
  return markdown
    .split('\n')
    .filter((line) => line.startsWith('<<<'))
    .map((line) => (line.slice(3).trim().split(/\s+/)[0] ?? '').replace(/#.*$/, ''));
}

/** The file an include names, from `docs/`: `@` is the docs folder. */
export function includeFile(target: string, base: string): string {
  return path.join(base, 'docs', target.replace(/^@\//, ''));
}

/** The lines of an included file: the whole file, or its region, as VitePress shows it. */
export function shownText(target: string): string {
  const [file = '', region] = target.split('#');
  const text = readFileSync(includeFile(file, root), 'utf8');
  if (region === undefined) return text;
  return new RegExp(`// #region ${region}\\n([\\s\\S]*?)// #endregion ${region}\\n`).exec(text)?.[1] ?? '';
}

/** The files a page shows under a line that is their path (`` `src/main.ts`: ``), by path. */
export function namedFilesOf(markdown: string): Record<string, string> {
  return Object.fromEntries([...markdown.matchAll(/^`([^`\n]+)`:\n\n<<< (\S+)$/gm)].map((match) => [match[1] ?? '', shownText(match[2] ?? '')]));
}

/** The lines of the shell blocks of a page, in order. */
export function commandsOf(markdown: string): string[] {
  return [...markdown.matchAll(/^```bash\n([\s\S]*?)^```$/gm)].flatMap((match) => (match[1] ?? '').trimEnd().split('\n'));
}

// ---------------------------------------------------------------- processes

export function run(command: string, args: readonly string[], cwd: string, env: NodeJS.ProcessEnv = {}): { stdout: string; stderr: string; status: number | null } {
  const ran = spawnSync(command, args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, NODE_ENV: 'production', ...env } });
  return { stdout: ran.stdout, stderr: ran.stderr, status: ran.status };
}

// ---------------------------------------------------------------- the toolchains

export function modules(name: string): string {
  return realpathSync(path.join(root, 'packages/unplugin/node_modules', name));
}

export function versionOf(directory: string): string {
  return (JSON.parse(readFileSync(path.join(directory, 'package.json'), 'utf8')) as { version: string }).version;
}

/** The TypeScript of core that is 7.1.2: what a project on 7.1 has as `typescript`. */
export function nativeTypescript(): string {
  return realpathSync(path.join(root, 'packages/core/node_modules/typescript-native'));
}

/** The toolchains linked from this repository, by package name. TypeScript is the repository's own, copied into the tsc project. */
export function linkedToolchains(): Record<string, string> {
  return {
    typescript: NATIVE ? nativeTypescript() : path.join(root, 'node_modules/typescript'),
    vite: modules('vite'),
    rollup: modules('rollup'),
    rolldown: modules('rolldown'),
    webpack: modules('webpack'),
    esbuild: modules('esbuild'),
    'rollup-plugin-esbuild': modules('rollup-plugin-esbuild'),
    'esbuild-loader': modules('esbuild-loader'),
    '@rspack/core': modules('@rspack/core'),
    'ts-patch': modules('ts-patch'),
  };
}

/** `ts-patch install -s` on `typescript`, a copy: ts-patch writes into the folder it is given. */
function patchCopy(typescript: string, cwd: string): void {
  const patched = run(process.execPath, [path.join(modules('ts-patch'), 'bin/ts-patch.js'), 'install', '-s', '--no-cache', '--dir', typescript], cwd);
  expect(patched.status, `ts-patch install\n${patched.stdout}\n${patched.stderr}`).toBe(0);
}

/** A copy of the TypeScript of `source` as the `node_modules/typescript` of `project`, with `node_modules/.bin/tsc` linked to it. */
export function placeTypescript(project: string, source: string): string {
  const copy = path.join(project, 'node_modules/typescript');
  cpSync(source, copy, { recursive: true, dereference: true });
  mkdirSync(path.join(project, 'node_modules/.bin'), { recursive: true });
  if (!existsSync(path.join(project, 'node_modules/.bin/tsc'))) symlinkSync('../typescript/bin/tsc', path.join(project, 'node_modules/.bin/tsc'));
  return copy;
}

/**
 * The tsc project holds its own patched copy of a TypeScript, `source`: `ts-patch install -s` (what the `prepare` script
 * of the example runs, which the installs of the tests skip with `--ignore-scripts`) runs on the copy, and
 * `node_modules/.bin/tsc` of the project links to the copy, so `npm run build` runs the patched `tsc`.
 */
export function patchTypescript(project: string, source: string): void {
  const copy = placeTypescript(project, source);
  patchCopy(copy, project);
  expect(realpathSync(path.join(project, 'node_modules/.bin/tsc'))).toBe(realpathSync(path.join(copy, 'bin/tsc')));
  const checked = run(process.execPath, [path.join(modules('ts-patch'), 'bin/ts-patch.js'), 'check', '--dir', copy], project);
  expect(`${checked.stdout}${checked.stderr}`, 'ts-patch check on the copy').toMatch(/patched/i);
}

// ---------------------------------------------------------------- the build workspaces

const workspaces: string[] = [];
const patchedCopies = new Map<string, string>();

/** For `afterAll`: every workspace and patched copy the test file made. */
export function removeWorkspaces(): void {
  for (const dir of workspaces) rmSync(dir, { recursive: true, force: true });
  workspaces.length = 0;
  patchedCopies.clear();
}

/**
 * A patched copy of the TypeScript of `source`, made once: what a workspace links as `typescript`. The plugin resolves it, and
 * `neosyringe-tsc-guard` stops an unpatched one; the repository's `node_modules` stays unpatched.
 */
function patchedTypescript(source: string): string {
  const known = patchedCopies.get(source);
  if (known !== undefined) return known;
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-setup-examples-typescript-')));
  workspaces.push(dir);
  const copy = path.join(dir, 'typescript');
  cpSync(source, copy, { recursive: true, dereference: true });
  patchCopy(copy, dir);
  patchedCopies.set(source, copy);
  return copy;
}

/** `typescript`, the repository's own by default, is linked as a patched copy; 7.1.2 takes no ts-patch and is linked as it is. */
function workspaceInput(dir: string, typescript: string): WorkspaceInput {
  const prefixes: Record<string, string> = {
    neosyringe: 'djodjonx-neosyringe-0',
    core: 'djodjonx-neosyringe-core-',
    ui: 'djodjonx-neosyringe-ui-',
    cli: 'djodjonx-neosyringe-cli-',
    unplugin: 'djodjonx-neosyringe-plugin-',
  };
  const files = readdirSync(path.join(dir, 'archives'));
  const archive = (name: string): string => path.join(dir, 'archives', files.find((file) => file.startsWith(prefixes[name] ?? '\0')) ?? '');
  return {
    dir,
    archives: {
      '@djodjonx/neosyringe': archive('neosyringe'),
      '@djodjonx/neosyringe-core': archive('core'),
      '@djodjonx/neosyringe-ui': archive('ui'),
      '@djodjonx/neosyringe-cli': archive('cli'),
      '@djodjonx/neosyringe-plugin': archive('unplugin'),
    },
    linked: { ...linkedToolchains(), typescript: versionOf(typescript).startsWith('7.') ? typescript : patchedTypescript(typescript) },
    workspaces: ['packages/*'],
  };
}

/** A workspace of the packed packages whose `typescript` is `typescript`: what a project that builds in it resolves. */
export function makeWorkspace(typescript: string = linkedToolchains().typescript ?? ''): string {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-setup-examples-')));
  workspaces.push(dir);
  mkdirSync(path.join(dir, 'archives'));
  placeArchives(path.join(dir, 'archives'), process.env.NEOSYRINGE_CANDIDATE, root, PUBLIC);
  installWorkspace(workspaceInput(dir, typescript), attemptsFor(forcedInstaller(process.env.NEOSYRINGE_WORKSPACE_INSTALLER)));
  return dir;
}
