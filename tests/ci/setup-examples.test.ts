import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { proseLines, proseWords } from '../../scripts/docs/prose-words.mjs';
import { placeArchives } from './helpers/archives';
import { satisfies } from './helpers/ranges';
import { attemptsFor, forcedInstaller, installWorkspace, type WorkspaceInput } from './helpers/workspace-install';

// One setup page per toolchain (docs/guide/setup/), each backed by a project of examples/setup/<toolchain>/. The test
// installs the packed packages and the linked toolchains of this repository into a scratch workspace, copies each
// example into it, runs `npm run build` then `npm start` as the page writes them, and expects the line of the container.
// The test adds no file, loader or plugin to an example. It checks the pages (sections, includes, size, links) and that
// the toolchain versions the build used satisfy the ranges the example declares.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SETUP = 'examples/setup';
const BASE = 'examples/getting-started';
const EXAMPLES = ['vite', 'rollup', 'rolldown', 'webpack', 'rspack', 'esbuild', 'tsc'] as const;
const PAGES = ['vite', 'rollup', 'webpack', 'esbuild', 'tsc'] as const;
const PUBLIC = ['neosyringe', 'core', 'ui', 'cli', 'unplugin'];
const PACKED = ['@djodjonx/neosyringe', '@djodjonx/neosyringe-core', '@djodjonx/neosyringe-ui', '@djodjonx/neosyringe-cli', '@djodjonx/neosyringe-plugin'];
const ANSWER = '[LOG] Creating user: John Doe';
const TOOLCHAINS = ['vite', 'rollup', 'rolldown', 'webpack', '@rspack/core', 'esbuild', 'typescript', 'rollup-plugin-esbuild', 'esbuild-loader', 'ts-patch'];
const SECTIONS = ['Install', 'Configure', 'Scripts', 'Build and run', 'Common mistakes', 'Next'];
/** The H2 list of each page: Rolldown follows Build and run on the Rollup page, Rspack on the webpack page. */
const H2: Record<(typeof PAGES)[number], string[]> = {
  vite: SECTIONS,
  rollup: ['Install', 'Configure', 'Scripts', 'Build and run', 'Rolldown', 'Common mistakes', 'Next'],
  webpack: ['Install', 'Configure', 'Scripts', 'Build and run', 'Rspack', 'Common mistakes', 'Next'],
  esbuild: SECTIONS,
  tsc: SECTIONS,
};
/** The files of an example that a page includes, by page. */
const INCLUDED: Record<(typeof PAGES)[number], string[]> = {
  vite: ['vite/vite.config.ts', 'vite/package.json', 'vite/run.mjs', 'vite/index.html', 'vite/tsconfig.json'],
  rollup: ['rollup/rollup.config.js', 'rollup/package.json', 'rollup/tsconfig.json', 'rolldown/rolldown.config.js', 'rolldown/package.json'],
  webpack: ['webpack/webpack.config.js', 'webpack/package.json', 'webpack/tsconfig.json', 'webpack/build.js', 'rspack/rspack.config.js', 'rspack/package.json', 'rspack/build.js'],
  esbuild: ['esbuild/esbuild.config.js', 'esbuild/package.json', 'esbuild/tsconfig.json'],
  tsc: ['tsc/tsconfig.json', 'tsc/package.json', 'tsc/prepare.mjs'],
};
const MAX_WORDS = 300;
const FIRST_CODE_LINE = 12;
const BUILD_TIMEOUT = 120_000;

function read(file: string, base: string = root): string {
  return readFileSync(path.join(base, file), 'utf8');
}

/** The file, or '' while it does not exist, so a missing page fails on the assertion about its content. */
function readOrEmpty(file: string, base: string = root): string {
  const full = path.join(base, file);
  return existsSync(full) ? readFileSync(full, 'utf8') : '';
}

function page(name: string): string {
  return readOrEmpty(`docs/guide/setup/${name}.md`);
}

// ---------------------------------------------------------------- the checks, each one a function of text or files

/** The files under `dir`, as `/`-separated paths relative to it. */
function filesUnder(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const found: string[] = [];
  const walk = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else found.push(path.relative(dir, full).split(path.sep).join('/'));
    }
  };
  walk(dir);
  return found.sort();
}

/** A source with `.ts` on each relative import: what the Deno example holds, since Deno resolves no specifier without it. */
function withTsImports(source: Buffer): Buffer {
  return Buffer.from(source.toString('utf8').replace(/^((?:import|export)\b[^\n]*\bfrom '\.{1,2}\/[^'\n]*)'/gm, "$1.ts'"));
}

/**
 * Problems of the `src/` of one example against the folder it must copy: same list of files, same bytes, those `expectedOf`
 * makes of the file of the folder.
 */
function srcProblems(exampleDir: string, baseDir: string, label: string, expectedOf: (source: Buffer) => Buffer = (source) => source): string[] {
  const problems: string[] = [];
  const expected = filesUnder(baseDir);
  const actual = filesUnder(path.join(exampleDir, 'src'));
  for (const file of expected) {
    if (!actual.includes(file)) problems.push(`${label}: src/${file} is missing, ${BASE}/${file} has no copy`);
    else if (!expectedOf(readFileSync(path.join(baseDir, file))).equals(readFileSync(path.join(exampleDir, 'src', file)))) {
      problems.push(`${label}: src/${file} differs from ${BASE}/${file}`);
    }
  }
  for (const file of actual) if (!expected.includes(file)) problems.push(`${label}: src/${file} is not in ${BASE}`);
  return problems;
}

interface Manifest {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

/**
 * Problems of one example `package.json`: each dependency is either packed (an archive of the product) or has a version
 * (`provided`: the toolchains linked or copied for the build), and that version satisfies its range.
 */
function rangeProblems(label: string, manifest: Manifest, provided: Readonly<Record<string, string>>, packed: readonly string[]): string[] {
  const problems: string[] = [];
  for (const [name, range] of Object.entries({ ...manifest.dependencies, ...manifest.devDependencies })) {
    if (packed.includes(name)) continue;
    const version = provided[name];
    if (version === undefined) {
      problems.push(`${label}: ${name} is neither linked, copied nor packed`);
      continue;
    }
    const ok = satisfies(version, range);
    if (ok === undefined) problems.push(`${label}: ${name} range "${range}" is not x.y.z, ^x.y.z or ~x.y.z`);
    else if (!ok) problems.push(`${label}: ${name} ${version} is outside "${range}"`);
  }
  return problems;
}

/** The text between the H2 `## <name>` and the next H2, '' when the heading is missing. */
function sectionOf(markdown: string, name: string): string {
  const lines = markdown.split('\n');
  const start = lines.findIndex((line) => line === `## ${name}`);
  if (start === -1) return '';
  const length = lines.slice(start + 1).findIndex((line) => line.startsWith('## '));
  return lines.slice(start + 1, length === -1 ? undefined : start + 1 + length).join('\n');
}

/** The H2 headings of a page, outside code fences. */
function h2Of(markdown: string): string[] {
  return proseLines(markdown).filter(({ text }) => text.startsWith('## ')).map(({ text }) => text.slice(3).trim());
}

/** The targets of the `<<<` lines of a page, with the `{lang}` and `#region` suffixes dropped. */
function includesOf(markdown: string): string[] {
  return markdown
    .split('\n')
    .filter((line) => line.startsWith('<<<'))
    .map((line) => (line.slice(3).trim().split(/\s+/)[0] ?? '').replace(/#.*$/, ''));
}

/** The file an include names, from `docs/`: `@` is the docs folder. */
function includeFile(target: string, base: string): string {
  return path.join(base, 'docs', target.replace(/^@\//, ''));
}

/** The sentences of the prose of a page: one ends at a period followed by a space or by the end of its line. */
function sentencesOf(markdown: string): string[] {
  return proseLines(markdown).flatMap(({ text }) => text.split(/(?<=\.)(?:\s+|$)/)).filter((sentence) => sentence !== '');
}

/** The folders that the sentences of a page linking the quick start name, as `` `name` folder``. */
function sourcesFoldersOf(markdown: string): string[] {
  return sentencesOf(markdown)
    .filter((sentence) => sentence.includes('](/guide/quick-start)'))
    .flatMap((sentence) => [...sentence.matchAll(/`([^`]+)` folder\b/g)].map((match) => match[1] ?? ''));
}

/** Problems of one page on the includes: no inline config, every target exists under `examples/setup/`, the expected files are included. */
function includeProblems(label: string, markdown: string, base: string, expected: readonly string[]): string[] {
  const problems: string[] = [];
  markdown.split('\n').forEach((text, at) => {
    if (text.startsWith('<<<')) return;
    if (/neoSyringePlugin\./.test(text) || /@djodjonx\/neosyringe-plugin\/transformer/.test(text)) {
      problems.push(`${label}:${at + 1} inline config: ${text.trim()}`);
    }
  });
  const targets = includesOf(markdown);
  for (const target of targets) {
    const file = includeFile(target, base);
    if (!existsSync(file)) problems.push(`${label}: include target ${target} does not exist`);
    else if (!path.relative(path.join(base, SETUP), file).split(path.sep).every((part) => part !== '..')) {
      problems.push(`${label}: include target ${target} is not under ${SETUP}`);
    }
  }
  for (const file of expected) {
    if (!targets.some((target) => target.endsWith(`/${SETUP}/${file}`))) problems.push(`${label}: ${file} is not included`);
  }
  return problems;
}

/** The first line (1-based) of a code block: a fence or a `<<<` include. */
function firstCodeLine(markdown: string): number {
  const at = markdown.split('\n').findIndex((line) => /^\s*(`{3,}|~{3,})/.test(line) || line.startsWith('<<<'));
  return at === -1 ? Number.POSITIVE_INFINITY : at + 1;
}

/** Problems of one page on size: prose words, first code line, Bun or Deno. */
function sizeProblems(label: string, markdown: string): string[] {
  const problems: string[] = [];
  if (markdown === '') return [`${label}: the page does not exist`];
  const words = proseWords(markdown);
  if (words > MAX_WORDS) problems.push(`${label}: ${words} prose words, more than ${MAX_WORDS}`);
  const first = firstCodeLine(markdown);
  if (first > FIRST_CODE_LINE) problems.push(`${label}: the first code block starts at line ${first}, after line ${FIRST_CODE_LINE}`);
  const named = /\b(bun|deno)\b/i.exec(markdown);
  if (named !== null) problems.push(`${label}: names ${named[1]}`);
  return problems;
}

// ---------------------------------------------------------------- scratch folders

let scratch: string[] = [];

afterEach(() => {
  for (const dir of scratch) rmSync(dir, { recursive: true, force: true });
  scratch = [];
});

function scratchDir(): string {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'setup-examples-')));
  scratch.push(dir);
  return dir;
}

function write(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

// ---------------------------------------------------------------- the build workspace

let ws = '';

/** The workspaces of the tests that need another `typescript` than the one of `ws`. */
const otherWorkspaces: string[] = [];

afterAll(() => {
  if (ws !== '') rmSync(ws, { recursive: true, force: true });
  for (const dir of otherWorkspaces) rmSync(dir, { recursive: true, force: true });
});

function modules(name: string): string {
  return realpathSync(path.join(root, 'packages/unplugin/node_modules', name));
}

function versionOf(directory: string): string {
  return (JSON.parse(readFileSync(path.join(directory, 'package.json'), 'utf8')) as { version: string }).version;
}

/**
 * The job `TypeScript 7.1` names the binding the projects must read with. For `typescript-native` they get the 7.1.2 package of core
 * as their `typescript`; the tsc project then builds with `npm run build:ts7`, with no ts-patch. Its ts-patch build on the
 * repository's own compiler (6.0.3 in that job) is the project of the test of the two toolchains.
 */
const EXPECTED_BINDING = process.env.NEOSYRINGE_EXPECT_BINDING;
const NATIVE = EXPECTED_BINDING === 'typescript-native';
const BUILT = EXAMPLES;

/** `ts-patch install -s` on `typescript`, a copy: ts-patch writes into the folder it is given. */
function patchCopy(typescript: string, cwd: string): void {
  const patched = run(process.execPath, [path.join(modules('ts-patch'), 'bin/ts-patch.js'), 'install', '-s', '--no-cache', '--dir', typescript], cwd);
  expect(patched.status, `ts-patch install\n${patched.stdout}\n${patched.stderr}`).toBe(0);
}

const patchedCopies = new Map<string, string>();

/**
 * A patched copy of the TypeScript of `source`, made once: what a workspace links as `typescript`. The plugin resolves it, and
 * `neosyringe-tsc-guard` stops an unpatched one; the repository's `node_modules` stays unpatched.
 */
function patchedTypescript(source: string): string {
  const known = patchedCopies.get(source);
  if (known !== undefined) return known;
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-setup-examples-typescript-')));
  otherWorkspaces.push(dir);
  const copy = path.join(dir, 'typescript');
  cpSync(source, copy, { recursive: true, dereference: true });
  patchCopy(copy, dir);
  patchedCopies.set(source, copy);
  return copy;
}

/** The toolchains linked from this repository, by package name. TypeScript is the repository's own, copied into the tsc project. */
function linkedToolchains(): Record<string, string> {
  return {
    typescript: NATIVE ? realpathSync(path.join(root, 'packages/core/node_modules/typescript-native')) : path.join(root, 'node_modules/typescript'),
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

/** `typescript`, the repository's own by default, is linked as a patched copy; 7.1.2 takes no ts-patch and is linked as it is. */
function workspaceInput(dir: string, typescript: string = linkedToolchains().typescript ?? ''): WorkspaceInput {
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

function installWorkspaceOnce(): void {
  if (ws !== '') return;
  ws = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-setup-examples-')));
  mkdirSync(path.join(ws, 'archives'));
  placeArchives(path.join(ws, 'archives'), process.env.NEOSYRINGE_CANDIDATE, root, PUBLIC);
  installWorkspace(workspaceInput(ws), attemptsFor(forcedInstaller(process.env.NEOSYRINGE_WORKSPACE_INSTALLER)));
}

/** A second workspace of the same packages, whose `typescript` is `typescript`: what a project that builds with ts-patch resolves. */
function installWorkspaceWith(typescript: string): string {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-setup-examples-ts-')));
  otherWorkspaces.push(dir);
  mkdirSync(path.join(dir, 'archives'));
  placeArchives(path.join(dir, 'archives'), process.env.NEOSYRINGE_CANDIDATE, root, PUBLIC);
  installWorkspace(workspaceInput(dir, typescript), attemptsFor(forcedInstaller(process.env.NEOSYRINGE_WORKSPACE_INSTALLER)));
  return dir;
}

function run(command: string, args: readonly string[], cwd: string, env: NodeJS.ProcessEnv = {}): { stdout: string; stderr: string; status: number | null } {
  const ran = spawnSync(command, args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, NODE_ENV: 'production', ...env } });
  return { stdout: ran.stdout, stderr: ran.stderr, status: ran.status };
}

/** The `.js` files of a folder, recursively, concatenated: the output of a build. */
function outputOf(dist: string): string {
  return filesUnder(dist)
    .filter((file) => file.endsWith('.js'))
    .map((file) => readFileSync(path.join(dist, file), 'utf8'))
    .join('\n');
}

/**
 * The tsc project holds its own patched copy of a TypeScript, `source`: `ts-patch install -s` (what the `prepare` script
 * of the example runs, which the installs of this test skip with `--ignore-scripts`) runs on the copy, and
 * `node_modules/.bin/tsc` of the project links to the copy, so `npm run build` runs the patched `tsc`.
 */
function patchTypescript(project: string, source: string): void {
  const copy = path.join(project, 'node_modules/typescript');
  cpSync(source, copy, { recursive: true, dereference: true });
  patchCopy(copy, project);
  mkdirSync(path.join(project, 'node_modules/.bin'), { recursive: true });
  symlinkSync('../typescript/bin/tsc', path.join(project, 'node_modules/.bin/tsc'));
  expect(realpathSync(path.join(project, 'node_modules/.bin/tsc'))).toBe(realpathSync(path.join(copy, 'bin/tsc')));
  const checked = run(process.execPath, [path.join(modules('ts-patch'), 'bin/ts-patch.js'), 'check', '--dir', copy], project);
  expect(`${checked.stdout}${checked.stderr}`, 'ts-patch check on the copy').toMatch(/patched/i);
}

/** Versions of the toolchains of the build: the linked ones, and the copy of TypeScript in the project. */
function providedVersions(): Record<string, string> {
  const provided: Record<string, string> = {};
  for (const name of TOOLCHAINS) provided[name] = versionOf(linkedToolchains()[name] ?? '');
  return provided;
}

// ---------------------------------------------------------------- a project made of what a setup page shows

/**
 * A project of the files the page includes and no other file of its example, with the sources of the quick start in the folder
 * the page names (`src` while it names none), in `pages/<folder>` of the workspace. `example` is the second toolchain of a page:
 * it keeps the `tsconfig.json` the page shows for the first one.
 */
function projectOfPage(name: 'vite' | 'esbuild' | 'rollup' | 'webpack', folder: string = name, example: string = name): string {
  installWorkspaceOnce();
  const project = path.join(ws, 'pages', folder);
  for (const target of includesOf(page(name))) {
    const file = includeFile(target, root);
    const shown = path.relative(path.join(root, SETUP), file).split(path.sep);
    if (shown[0] === example || shown[1] === 'tsconfig.json') cpSync(file, path.join(project, ...shown.slice(1)));
  }
  cpSync(path.join(root, BASE), path.join(project, sourcesFoldersOf(page(name))[0] ?? 'src'), { recursive: true });
  return project;
}

/** The lines of an included file: the whole file, or its region, as VitePress shows it. */
function shownText(target: string): string {
  const [file = '', region] = target.split('#');
  const text = readFileSync(includeFile(file, root), 'utf8');
  if (region === undefined) return text;
  return new RegExp(`// #region ${region}\\n([\\s\\S]*?)// #endregion ${region}\\n`).exec(text)?.[1] ?? '';
}

/** The files a page shows under a line that is their path (`` `src/main.ts`: ``), by path. */
function namedFilesOf(markdown: string): Record<string, string> {
  return Object.fromEntries([...markdown.matchAll(/^`([^`\n]+)`:\n\n<<< (\S+)$/gm)].map((match) => [match[1] ?? '', shownText(match[2] ?? '')]));
}

/** The lines of the shell blocks of a page, in order. */
function commandsOf(markdown: string): string[] {
  return [...markdown.matchAll(/^```bash\n([\s\S]*?)^```$/gm)].flatMap((match) => (match[1] ?? '').trimEnd().split('\n'));
}

/** `npm run build` and `npm start` in `project`, as the page writes them, and the line of the container. */
function buildsAndStarts(name: string, project: string): void {
  const built = run('npm', ['run', 'build'], project);
  expect(built.status, `${name}: npm run build\n${built.stdout}\n${built.stderr}`).toBe(0);
  const started = run('npm', ['start'], project);
  expect(started.status, `${name}: npm start\n${started.stdout}\n${started.stderr}`).toBe(0);
  expect(started.stdout, `${name}: npm start`).toContain(ANSWER);
}

// ---------------------------------------------------------------- the `prepare` script of the tsc example

/** The TypeScript of core that is 7.1.2: what a project on 7.1 has as `typescript`. */
function nativeTypescript(): string {
  return realpathSync(path.join(root, 'packages/core/node_modules/typescript-native'));
}

/**
 * A scratch project that holds `prepare.mjs` of the tsc example and nothing installed. The script is written empty while the
 * example has none, so a test then fails on what `prepare` did.
 */
function prepareProject(): string {
  const project = scratchDir();
  write(path.join(project, 'package.json'), '{ "name": "scratch", "private": true }\n');
  write(path.join(project, 'prepare.mjs'), readOrEmpty(`${SETUP}/tsc/prepare.mjs`));
  return project;
}

/** `node prepare.mjs` in `project`. ts-patch keeps its cache in the project, never in the repository. */
function prepare(project: string, env: NodeJS.ProcessEnv = {}): { stdout: string; stderr: string; status: number | null } {
  return run(process.execPath, ['prepare.mjs'], project, { TSP_CACHE_DIR: path.join(project, '.tsp-cache'), ...env });
}

/** The real ts-patch, linked, and a copy of the repository's TypeScript: ts-patch never writes through a link. */
function realPrepareProject(): { project: string; typescript: string } {
  const project = prepareProject();
  const typescript = path.join(project, 'node_modules/typescript');
  cpSync(path.join(root, 'node_modules/typescript'), typescript, { recursive: true, dereference: true });
  symlinkSync(modules('ts-patch'), path.join(project, 'node_modules/ts-patch'));
  return { project, typescript };
}

/** What `ts-patch check` prints for a patched TypeScript, as far as `prepare` reads it. */
const PATCHED = '[+] tsc.js is patched\n[+] typescript.js is patched\n';

/**
 * A `typescript` of which only the version exists, and a `ts-patch` that records its arguments in `calls.log`. STUB_FAIL names
 * the command that exits 1, STUB_CHECK is what `check` prints.
 */
function stubPrepareProject(version: string): { project: string; calls: () => string[] } {
  const project = prepareProject();
  const log = path.join(project, 'calls.log');
  write(path.join(project, 'node_modules/typescript/package.json'), JSON.stringify({ name: 'typescript', version }));
  write(path.join(project, 'node_modules/ts-patch/package.json'), JSON.stringify({ name: 'ts-patch', version: '0.0.0' }));
  write(
    path.join(project, 'node_modules/ts-patch/bin/ts-patch.js'),
    [
      `require('node:fs').appendFileSync(${JSON.stringify(log)}, process.argv.slice(2).join(' ') + '\\n');`,
      'if (process.argv[2] === process.env.STUB_FAIL) process.exit(1);',
      `if (process.argv[2] === 'check') process.stdout.write(process.env.STUB_CHECK ?? ${JSON.stringify(PATCHED)});`,
    ].join('\n'),
  );
  return { project, calls: () => readOrEmpty('calls.log', project).split('\n').filter((line) => line !== '') };
}

// ---------------------------------------------------------------- the scripts and the command, as the three sources write them

/** The `<details>` block of the README that documents the `tsc` route. */
function readmeTsc(): string {
  const readme = read('README.md');
  const start = readme.indexOf('<summary><strong>TypeScript compiler (ts-patch)');
  return start === -1 ? '' : readme.slice(start, readme.indexOf('</details>', start));
}

/** The `scripts` of every `json` block of a text, merged. */
function scriptsOfJsonBlocks(markdown: string): Record<string, string> {
  const blocks = [...markdown.matchAll(/```json\n([\s\S]*?)```/g)].map((match) => JSON.parse(match[1] ?? '{}') as { scripts?: Record<string, string> });
  return Object.assign({}, ...blocks.map((block) => block.scripts ?? {})) as Record<string, string>;
}

/** The rows of the Markdown tables of a text, without the separator rows and the backticks. */
function tableOf(markdown: string): string[][] {
  return proseLines(markdown)
    .map(({ text }) => text.trim())
    .filter((text) => text.startsWith('|') && !/^\|[\s:|-]+\|$/.test(text))
    .map((text) => text.slice(1, -1).split('|').map((cell) => cell.replaceAll('`', '').trim()));
}

// ---------------------------------------------------------------- tests

describe('setup examples', () => {
  it('five pages exist, sidebar lists them', () => {
    for (const name of PAGES) expect(existsSync(path.join(root, `docs/guide/setup/${name}.md`)), `docs/guide/setup/${name}.md`).toBe(true);
    const config = read('docs/.vitepress/config.ts');
    const at = config.indexOf("text: 'Set up by toolchain'");
    expect(at, 'the sidebar has a group "Set up by toolchain"').toBeGreaterThanOrEqual(0);
    const items = /items:\s*\[([\s\S]*?)\n\s*\]/.exec(config.slice(at))?.[1] ?? '';
    const links = [...items.matchAll(/link:\s*'([^']+)'/g)].map((match) => match[1]);
    // The pages of Bun and Deno follow: tests/ci/rt-pages.test.ts holds their rules. Then the development tools page: tests/ci/development-page.test.ts.
    expect(links).toEqual([...PAGES, 'bun', 'deno', 'development'].map((name) => `/guide/setup/${name}`));
  });

  it('each page holds its H2 list', () => {
    for (const name of PAGES) {
      expect(h2Of(page(name)), name).toEqual(H2[name]);
    }
    // The helper sees an H2 inside a code fence as code, not as a heading.
    expect(h2Of('## One\n\n```md\n## Two\n```\n\n## Three\n')).toEqual(['One', 'Three']);
  });

  it('no inline config', () => {
    for (const name of PAGES) {
      expect(includeProblems(`${name}.md`, page(name), root, INCLUDED[name]), name).toEqual([]);
    }
    const base = scratchDir();
    write(path.join(base, SETUP, 'vite/vite.config.ts'), 'export default {};\n');
    write(path.join(base, 'docs/guide/setup/p.md'), '<<< @/../examples/setup/vite/vite.config.ts\n');
    expect(includeProblems('p.md', read('docs/guide/setup/p.md', base), base, ['vite/vite.config.ts'])).toEqual([]);
    expect(includeProblems('p.md', 'plugins: [neoSyringePlugin.vite()]\n', base, [])).toEqual(['p.md:1 inline config: plugins: [neoSyringePlugin.vite()]']);
    expect(includeProblems('p.md', '{ "transform": "@djodjonx/neosyringe-plugin/transformer" }\n', base, [])).toHaveLength(1);
    expect(includeProblems('p.md', '<<< @/../examples/setup/vite/missing.ts\n', base, [])).toEqual(['p.md: include target @/../examples/setup/vite/missing.ts does not exist']);
    expect(includeProblems('p.md', '<<< @/../examples/setup/vite/vite.config.ts\n', base, ['rollup/rollup.config.js'])).toEqual(['p.md: rollup/rollup.config.js is not included']);
  });

  it('a page that stops showing a file its build needs is one problem', () => {
    const needed = [
      ['vite', 'vite/tsconfig.json'],
      ['vite', 'vite/index.html'],
      ['esbuild', 'esbuild/tsconfig.json'],
      ['rollup', 'rollup/tsconfig.json'],
      ['webpack', 'webpack/tsconfig.json'],
    ] as const;
    for (const [name, file] of needed) {
      const include = `<<< @/../${SETUP}/${file}`;
      const lines = page(name).split('\n');
      expect(lines, `${name}.md`).toContain(include);
      const without = lines.filter((line) => line !== include).join('\n');
      expect(includeProblems(`${name}.md`, without, root, INCLUDED[name])).toEqual([`${name}.md: ${file} is not included`]);
    }
  });

  it('each setup page shows its tsconfig and names its sources folder', () => {
    for (const name of ['vite', 'esbuild', 'rollup', 'webpack'] as const) {
      expect(includesOf(page(name)), name).toContain(`@/../${SETUP}/${name}/tsconfig.json`);
      expect(sourcesFoldersOf(page(name)), name).toEqual(['src']);
    }
  });

  it('each setup page says the tsc init file does not fit', () => {
    // On webpack the file fits: the package is CommonJS, so TypeScript asks no extension of an import.
    for (const name of ['vite', 'esbuild', 'rollup'] as const) {
      const said = sentencesOf(page(name)).filter((sentence) => sentence.includes('`tsc --init`') && sentence.includes('does not fit'));
      expect(said, name).toHaveLength(1);
    }
  });

  it('the quick start shows the tsconfig of the Vite page', () => {
    const include = `@/../${SETUP}/vite/tsconfig.json`;
    expect(includesOf(read('docs/guide/quick-start.md'))).toContain(include);
    expect(includesOf(sectionOf(page('vite'), 'Configure'))).toContain(include);
  });

  it('page limits', () => {
    for (const name of PAGES) expect(sizeProblems(`${name}.md`, page(name)), name).toEqual([]);
    const words = `# T\n\n${'word '.repeat(MAX_WORDS + 1)}\n\n\`\`\`bash\nx\n\`\`\`\n`;
    expect(sizeProblems('p.md', words)).toEqual([`p.md: ${MAX_WORDS + 2} prose words, more than ${MAX_WORDS}`]);
    const late = `# T\n${'\ntext\n'.repeat(FIRST_CODE_LINE)}\n\`\`\`bash\nx\n\`\`\`\n`;
    expect(sizeProblems('p.md', late)).toHaveLength(1);
    expect(sizeProblems('p.md', '# T\n\n```bash\nx\n```\n\nRun it with Bun.\n')).toEqual(['p.md: names Bun']);
    expect(sizeProblems('p.md', '# T\n\n<<< @/../examples/setup/vite/vite.config.ts\n')).toEqual([]);
  });

  it('each example builds and runs', () => {
    installWorkspaceOnce();
    for (const name of BUILT) {
      const project = path.join(ws, 'projects', name);
      cpSync(path.join(root, SETUP, name), project, { recursive: true });
      // The tsc project builds with ts-patch on the repository's TypeScript (`build`), and with `neosyringe-check build` on 7.1.2.
      if (name === 'tsc' && !NATIVE) patchTypescript(project, linkedToolchains().typescript ?? '');
      const script = name === 'tsc' && NATIVE ? 'build:ts7' : 'build';
      const built = run('npm', ['run', script], project);
      expect(built.status, `${name}: npm run ${script}\n${built.stdout}\n${built.stderr}`).toBe(0);
      expect(outputOf(path.join(project, 'dist')), `${name}: the generated container is in the output`).toContain('NEO_CONTAINER_DESTROYED');
      const started = run('npm', ['start'], project);
      expect(started.status, `${name}: npm start\n${started.stdout}\n${started.stderr}`).toBe(0);
      expect(started.stdout, `${name}: npm start`).toContain(ANSWER);
    }
    // The versions the builds used are inside the ranges the examples declare.
    const provided = providedVersions();
    // The examples declare the TypeScript 5.9 range of the repository: a job on 7.1.2 does not hold them to it.
    for (const name of BUILT) {
      const manifest = JSON.parse(read(`${SETUP}/${name}/package.json`)) as Manifest;
      const problems = rangeProblems(name, manifest, provided, PACKED).filter((problem) => !NATIVE || !problem.startsWith(`${name}: typescript `));
      expect(problems, name).toEqual([]);
    }
    // The tsc project built with the patched copy: its `.bin/tsc` is a link to it.
    if (!NATIVE) expect(lstatSync(path.join(ws, 'projects/tsc/node_modules/.bin/tsc')).isSymbolicLink()).toBe(true);
  }, 20 * BUILD_TIMEOUT);

  it('each example page builds from the files it shows: Vite', () => {
    buildsAndStarts('vite', projectOfPage('vite'));
  }, 20 * BUILD_TIMEOUT);

  // The React and Vue templates of Vite: the root tsconfig.json holds no file, it references tsconfig.app.json.
  it('each example page builds from the files it shows: Vite behind a references-only root tsconfig', () => {
    const project = projectOfPage('vite', 'vite-references');
    renameSync(path.join(project, 'tsconfig.json'), path.join(project, 'tsconfig.app.json'));
    write(path.join(project, 'tsconfig.json'), '{ "files": [], "references": [{ "path": "./tsconfig.app.json" }] }\n');

    // With the config the page shows, the build refuses the references. The end of the message differs on TypeScript 7.1.
    const refused = run('npm', ['run', 'build'], project);
    expect(refused.status, `${refused.stdout}\n${refused.stderr}`).not.toBe(0);
    expect(`${refused.stdout}${refused.stderr}`).toContain('NEO_PROJECT_REFERENCES_UNSUPPORTED');

    const advice = proseLines(page('vite')).filter(({ text }) => /`project: '[^']+'`/.test(text));
    expect(advice.map(({ text }) => /`project: '([^']+)'`/.exec(text)?.[1]), 'the page names the option to pass').toEqual(['tsconfig.app.json']);
    for (const word of ['references', 'React', 'Vue']) expect(advice[0]?.text, `the sentence of the option names ${word}`).toContain(word);
    const option = /`(project: '[^']+')`/.exec(advice[0]?.text ?? '')?.[1] ?? '';

    const config = read('vite.config.ts', project);
    expect(config).toContain('neoSyringePlugin.vite()');
    write(path.join(project, 'vite.config.ts'), config.replace('neoSyringePlugin.vite()', `neoSyringePlugin.vite({ ${option} })`));
    buildsAndStarts('vite behind references', project);
  }, 20 * BUILD_TIMEOUT);

  it('each example page builds from the files it shows: esbuild', () => {
    buildsAndStarts('esbuild', projectOfPage('esbuild'));
  }, 20 * BUILD_TIMEOUT);

  it('each example page builds from the files it shows: Rollup and Rolldown', () => {
    buildsAndStarts('rollup', projectOfPage('rollup'));
    buildsAndStarts('rolldown', projectOfPage('rollup', 'rolldown', 'rolldown'));
  }, 20 * BUILD_TIMEOUT);

  it('each example page builds from the files it shows: webpack and Rspack', () => {
    buildsAndStarts('webpack', projectOfPage('webpack'));
    buildsAndStarts('rspack', projectOfPage('webpack', 'rspack', 'rspack'));
  }, 20 * BUILD_TIMEOUT);

  // The page alone, in an empty folder: its files at the paths it names, its commands in their order. The install lines are read,
  // not run: the workspace holds the packed packages.
  it('the quick start page builds and runs from the files it shows', () => {
    const markdown = read('docs/guide/quick-start.md');
    installWorkspaceOnce();
    const project = path.join(ws, 'pages/quick-start');
    mkdirSync(project, { recursive: true });
    for (const [file, text] of Object.entries(namedFilesOf(markdown))) write(path.join(project, file), text);

    const commands = commandsOf(markdown);
    const installed = commands.filter((command) => command.startsWith('npm install')).flatMap((command) => command.split(/\s+/).slice(2));
    expect(installed.filter((word) => !word.startsWith('-')).sort()).toEqual(['@djodjonx/neosyringe', '@djodjonx/neosyringe-plugin', 'typescript', 'vite']);

    const outputs = commands.filter((command) => !command.startsWith('npm install')).map((command) => {
      const [tool = '', ...args] = command.split(/\s+/);
      const ran = run(tool, args, project, { npm_config_offline: 'true' });
      expect(ran.status, `${command}\n${ran.stdout}\n${ran.stderr}`).toBe(0);
      return ran.stdout;
    });
    expect(outputs.at(-1), 'the last command prints the line of the container').toContain(ANSWER);
    expect(markdown, 'the page says what it prints').toContain(`\`${ANSWER}\``);
  }, 20 * BUILD_TIMEOUT);

  // Two builds of the tsc example. The first is the ts-patch build, in a workspace of its own whose `typescript` is the one of the
  // repository's root: 6.0.3 in the job `TypeScript 7.1`, so it runs there only (5.9.3 in the default job). The copy of that TypeScript
  // is patched in the project, and `npm run build` runs its guard and the patched `tsc`. The second is `npm run build:ts7` in the
  // workspace of the job, whose `typescript` is 7.1.2: `neosyringe-check build`, with no ts-patch.
  it.skipIf(!NATIVE)('each example: the tsc example prints the same on 6.0.3 and 7.1.2', () => {
    installWorkspaceOnce();
    const printed = (project: string): string => {
      const started = run('npm', ['start'], project);
      expect(started.status, `${project}: npm start\n${started.stdout}\n${started.stderr}`).toBe(0);
      return started.stdout.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '<uuid>');
    };

    const rootTypescript = path.join(root, 'node_modules/typescript');
    expect(versionOf(rootTypescript), 'the TypeScript of the repository').toMatch(/^(5\.9|6\.0)\./);
    const sixWorkspace = installWorkspaceWith(rootTypescript);
    const six = path.join(sixWorkspace, 'projects/tsc');
    cpSync(path.join(root, SETUP, 'tsc'), six, { recursive: true });
    patchTypescript(six, rootTypescript);
    const patched = run('npm', ['run', 'build'], six);
    expect(patched.status, `tsc: npm run build\n${patched.stdout}\n${patched.stderr}`).toBe(0);

    const seven = path.join(ws, 'projects/tsc-ts71');
    cpSync(path.join(root, SETUP, 'tsc'), seven, { recursive: true });
    const built = run('npm', ['run', 'build:ts7'], seven);
    expect(built.status, `tsc: npm run build:ts7\n${built.stdout}\n${built.stderr}`).toBe(0);
    expect(versionOf(realpathSync(path.join(ws, 'node_modules/typescript'))), 'the TypeScript of the 7.1.2 build').toBe('7.1.2');

    const expected = printed(six);
    expect(expected, 'the ts-patch build prints the answer').toContain(ANSWER);
    expect(printed(seven), 'the 7.1.2 build prints what the ts-patch build prints').toBe(expected);
  }, 20 * BUILD_TIMEOUT);

  // The job `TypeScript 7.1` sets NEOSYRINGE_EXPECT_BINDING: the six bundler projects then build on the 7.1.2 package of core.
  it.skipIf(EXPECTED_BINDING === undefined)('each example reads with the binding the job names', () => {
    installWorkspaceOnce();
    const expected = EXPECTED_BINDING;
    const names = EXAMPLES.filter((name) => name !== 'tsc');
    // What the plugin of the project reads: core as the plugin resolves it, and the compiler core resolves beside it.
    const script = [
      "import { createRequire } from 'node:module';",
      "import { pathToFileURL } from 'node:url';",
      "const core = createRequire(import.meta.resolve('@djodjonx/neosyringe-plugin')).resolve('@djodjonx/neosyringe-core/context');",
      'const { installedCompiler, selectBinding } = await import(pathToFileURL(core).href);',
      'const picked = selectBinding({ version: installedCompiler().version });',
      "console.log(JSON.stringify('unsupported' in picked ? 'unsupported' : picked.binding.id));",
    ].join('\n');
    const reported: Record<string, string> = {};
    for (const name of names) {
      const project = path.join(ws, 'projects', name);
      if (!existsSync(project)) cpSync(path.join(root, SETUP, name), project, { recursive: true });
      const read = run(process.execPath, ['--input-type=module', '-e', script], project);
      reported[name] = read.status === 0 ? (JSON.parse(read.stdout) as string) : `${read.stderr}`.slice(0, 500);
    }
    expect(reported).toEqual(Object.fromEntries(names.map((name) => [name, expected])));
  }, 20 * BUILD_TIMEOUT);

  it('src compare failures', () => {
    for (const name of EXAMPLES) expect(srcProblems(path.join(root, SETUP, name), path.join(root, BASE), name), name).toEqual([]);

    const copy = (): string => {
      const dir = scratchDir();
      cpSync(path.join(root, BASE), path.join(dir, 'src'), { recursive: true });
      return dir;
    };
    const base = path.join(root, BASE);
    const changed = copy();
    writeFileSync(path.join(changed, 'src/container.ts'), `${read(`${BASE}/container.ts`)}// drift\n`);
    expect(srcProblems(changed, base, 'x')).toEqual([`x: src/container.ts differs from ${BASE}/container.ts`]);

    const extra = copy();
    writeFileSync(path.join(extra, 'src/extra.ts'), 'export {};\n');
    expect(srcProblems(extra, base, 'x')).toEqual([`x: src/extra.ts is not in ${BASE}`]);

    const missing = copy();
    rmSync(path.join(missing, 'src/services/logger.ts'));
    expect(srcProblems(missing, base, 'x')).toEqual([`x: src/services/logger.ts is missing, ${BASE}/services/logger.ts has no copy`]);
  });

  // The two examples a test of tests/bun and tests/direct installs and runs: no job of this file builds them.
  it('the Bun and Deno examples copy getting-started', () => {
    const base = path.join(root, BASE);
    expect(srcProblems(path.join(root, SETUP, 'bun'), base, 'bun'), 'bun').toEqual([]);
    expect(srcProblems(path.join(root, SETUP, 'deno'), base, 'deno', withTsImports), 'deno').toEqual([]);

    const copy = (change: (file: string, source: string) => string): string => {
      const dir = scratchDir();
      for (const file of filesUnder(base)) write(path.join(dir, 'src', file), change(file, read(file, base)));
      return dir;
    };
    const suffixed = (file: string, source: string): string => withTsImports(Buffer.from(source)).toString('utf8') + (file === 'main.ts' ? '// drift\n' : '');
    expect(srcProblems(copy(suffixed), base, 'x', withTsImports)).toEqual([`x: src/main.ts differs from ${BASE}/main.ts`]);
    // A copy that keeps the imports as they are is not the Deno copy, and the other way round.
    const importing = ['container.ts', 'main.ts', 'services/user.service.ts'];
    const differ = importing.map((file) => `x: src/${file} differs from ${BASE}/${file}`);
    expect(srcProblems(copy((_, source) => source), base, 'x', withTsImports)).toEqual(differ);
    expect(srcProblems(copy((_, source) => withTsImports(Buffer.from(source)).toString('utf8')), base, 'x')).toEqual(differ);
    expect(withTsImports(Buffer.from("import { a } from '@djodjonx/neosyringe';\nexport * from '../b';\n")).toString('utf8')).toBe(
      "import { a } from '@djodjonx/neosyringe';\nexport * from '../b.ts';\n",
    );
  });

  it('range check failures', () => {
    const provided = { vite: '8.3.6', typescript: '5.9.3', rollup: '4.59.0' };
    const check = (devDependencies: Record<string, string>): string[] => rangeProblems('x', { devDependencies }, provided, ['@djodjonx/neosyringe-plugin']);
    expect(check({ vite: '8.3.6', typescript: '^5.9.3', rollup: '~4.59.0', '@djodjonx/neosyringe-plugin': '^0.6.1' })).toEqual([]);
    expect(check({ vite: '8.3.7' })).toEqual(['x: vite 8.3.6 is outside "8.3.7"']);
    expect(check({ typescript: '^5.10.0' })).toEqual(['x: typescript 5.9.3 is outside "^5.10.0"']);
    expect(check({ rollup: '~4.58.0' })).toEqual(['x: rollup 4.59.0 is outside "~4.58.0"']);
    expect(check({ vite: '>=8.0.0' })).toEqual(['x: vite range ">=8.0.0" is not x.y.z, ^x.y.z or ~x.y.z']);
    expect(check({ vite: '^8' })).toEqual(['x: vite range "^8" is not x.y.z, ^x.y.z or ~x.y.z']);
    expect(check({ vite: '8.x' })).toEqual(['x: vite range "8.x" is not x.y.z, ^x.y.z or ~x.y.z']);
    expect(check({ vite: '*' })).toEqual(['x: vite range "*" is not x.y.z, ^x.y.z or ~x.y.z']);
    expect(check({ left: '1.0.0' })).toEqual(['x: left is neither linked, copied nor packed']);
    expect(rangeProblems('x', { dependencies: { left: '1.0.0' } }, provided, [])).toEqual(['x: left is neither linked, copied nor packed']);
    // A caret on 0.y.z stays inside 0.y.
    expect(rangeProblems('x', { devDependencies: { a: '^0.6.1' } }, { a: '0.7.0' }, [])).toEqual(['x: a 0.7.0 is outside "^0.6.1"']);
    // Each real example declares ranges the linked toolchains satisfy.
    for (const name of EXAMPLES) {
      expect(existsSync(path.join(root, SETUP, name, 'package.json')), `${name}: package.json exists`).toBe(true);
      const manifest = JSON.parse(readOrEmpty(`${SETUP}/${name}/package.json`) || '{}') as Manifest;
      expect(rangeProblems(name, manifest, providedVersions(), PACKED), name).toEqual([]);
    }
    // The workspace links the toolchains the contract names.
    const real = providedVersions();
    expect(Object.keys(real).sort()).toEqual([...TOOLCHAINS].sort());
  });

  it('rollup example and page', () => {
    const manifest = JSON.parse(readOrEmpty(`${SETUP}/rollup/package.json`) || '{}') as Manifest;
    const names = Object.keys({ ...manifest.dependencies, ...manifest.devDependencies });
    expect(names).toContain('rollup-plugin-esbuild');
    expect(names).not.toContain('@rollup/plugin-typescript');
    const mistakes = sectionOf(page('rollup'), 'Common mistakes');
    expect(mistakes).toContain('NEO_BUNDLER_UNSUPPORTED');
    expect(mistakes).toMatch(/\]\(\/api\/errors[#)]/);
  });

  // Contract name: tsc prepare and guard (changed to the two scripts)
  it('tsc prepare and guard', () => {
    const manifest = JSON.parse(readOrEmpty(`${SETUP}/tsc/package.json`) || '{}') as { scripts?: Record<string, string>; devDependencies?: Record<string, string> };
    expect(manifest.scripts?.prepare).toBe('node prepare.mjs');
    expect(manifest.scripts?.build).toBe('neosyringe-tsc-guard && tsc');
    expect(manifest.scripts?.['build:ts7']).toBe('neosyringe-check build');
    expect(Object.keys(manifest.devDependencies ?? {}), 'the project installs the CLI that builds it on 7.1').toContain('@djodjonx/neosyringe-cli');
    expect(includesOf(page('tsc')).some((target) => target.endsWith(`/${SETUP}/tsc/package.json`)), 'the tsc page includes the package.json').toBe(true);
  });

  it.skipIf(NATIVE)('tsc build runs on the declared TypeScript 5.9', () => {
    installWorkspaceOnce();
    const project = path.join(ws, 'projects/tsc-declared');
    cpSync(path.join(root, SETUP, 'tsc'), project, { recursive: true });
    patchTypescript(project, path.join(root, 'node_modules/typescript'));
    const version = versionOf(path.join(project, 'node_modules/typescript'));
    const manifest = JSON.parse(read(`${SETUP}/tsc/package.json`)) as Manifest;
    expect(version, 'the TypeScript of the build').toMatch(/^5\.9\./);
    expect(satisfies(version, manifest.devDependencies?.typescript ?? ''), 'the example declares it').toBe(true);
    const built = run('npm', ['run', 'build'], project);
    expect(built.status, `tsc: npm run build\n${built.stdout}\n${built.stderr}`).toBe(0);
    const started = run('npm', ['start'], project);
    expect(started.status, `tsc: npm start\n${started.stdout}\n${started.stderr}`).toBe(0);
    expect(started.stdout).toContain(ANSWER);
  }, 20 * BUILD_TIMEOUT);

  it('each example: tsc builds with the 7.1.2 command', () => {
    const workspace = installWorkspaceWith(nativeTypescript());
    const project = path.join(workspace, 'projects/tsc');
    cpSync(path.join(root, SETUP, 'tsc'), project, { recursive: true });
    expect(versionOf(realpathSync(path.join(workspace, 'node_modules/typescript'))), 'the TypeScript of the build').toBe('7.1.2');
    const built = run('npm', ['run', 'build:ts7'], project);
    expect(built.status, `tsc: npm run build:ts7\n${built.stdout}\n${built.stderr}`).toBe(0);
    const started = run('npm', ['start'], project);
    expect(started.status, `tsc: npm start\n${started.stdout}\n${started.stderr}`).toBe(0);
    expect(started.stdout).toContain(ANSWER);
  }, 20 * BUILD_TIMEOUT);

  // A real `npm install` with its scripts, on the example without its dependencies: `dir/node_modules` holds them.
  it('each example: npm install of tsc passes prepare on 7.1.2', () => {
    const dir = scratchDir();
    const project = path.join(dir, 'tsc');
    cpSync(path.join(root, SETUP, 'tsc'), project, { recursive: true });
    const manifest = JSON.parse(read('package.json', project)) as Manifest;
    delete manifest.dependencies;
    delete manifest.devDependencies;
    write(path.join(project, 'package.json'), JSON.stringify(manifest));
    cpSync(nativeTypescript(), path.join(dir, 'node_modules/typescript'), { recursive: true, dereference: true });
    symlinkSync(modules('ts-patch'), path.join(dir, 'node_modules/ts-patch'));
    mkdirSync(path.join(dir, 'node_modules/.bin'));
    symlinkSync('../ts-patch/bin/ts-patch.js', path.join(dir, 'node_modules/.bin/ts-patch'));
    const installed = run('npm', ['install', '--offline', '--no-audit', '--no-fund'], project, { TSP_CACHE_DIR: path.join(dir, '.tsp-cache') });
    const output = `${installed.stdout}\n${installed.stderr}`;
    expect(installed.status, output).toBe(0);
    const said = output.split('\n').filter((line) => line.includes('build:ts7'));
    expect(said, output).toHaveLength(1);
    expect(said[0]).toContain('skipped');
  }, BUILD_TIMEOUT);

  it('tsc prepare patches and fails on a broken TypeScript', () => {
    // A good copy: patched, with colours forced, as a CI that exports FORCE_COLOR runs it.
    const good = realPrepareProject();
    const patched = prepare(good.project, { FORCE_COLOR: '1' });
    expect(patched.status, `${patched.stdout}\n${patched.stderr}`).toBe(0);
    const tsPatch = path.join(modules('ts-patch'), 'bin/ts-patch.js');
    const checked = run(process.execPath, [tsPatch, 'check', '--dir', good.typescript], good.project, {
      FORCE_COLOR: '0',
      TSP_CACHE_DIR: path.join(good.project, '.tsp-cache'),
    });
    expect(checked.stdout).toContain('tsc.js is patched');
    expect(checked.stdout).toContain('typescript.js is patched');

    // A broken copy: ts-patch exits 0, `prepare` does not.
    const broken = realPrepareProject();
    rmSync(path.join(broken.typescript, 'lib'), { recursive: true });
    mkdirSync(path.join(broken.typescript, 'lib'));
    const failed = prepare(broken.project);
    expect(failed.status, `${failed.stdout}\n${failed.stderr}`).not.toBe(0);

    // Each way ts-patch can report a failure.
    const failures: Record<string, NodeJS.ProcessEnv> = {
      'install exits 1': { STUB_FAIL: 'install' },
      'check exits 1': { STUB_FAIL: 'check' },
      'tsc.js is not patched': { STUB_CHECK: '[-] tsc.js is not patched.\n[+] typescript.js is patched\n' },
      'typescript.js is not patched': { STUB_CHECK: '[+] tsc.js is patched\n[-] typescript.js is not patched.\n' },
    };
    for (const [name, env] of Object.entries(failures)) {
      expect(prepare(stubPrepareProject('5.9.3').project, env).status, name).toBe(1);
    }
  }, BUILD_TIMEOUT);

  it('tsc prepare skips TypeScript 7 or later', () => {
    for (const version of ['5.9.3', '6.0.3']) {
      const { project, calls } = stubPrepareProject(version);
      const ran = prepare(project);
      expect(ran.status, `${version}\n${ran.stderr}`).toBe(0);
      expect(calls(), version).toEqual(['install -s', 'check']);
    }
    for (const version of ['7.0.2', '7.1.2', '8.0.0']) {
      const { project, calls } = stubPrepareProject(version);
      const ran = prepare(project);
      expect(ran.status, `${version}\n${ran.stderr}`).toBe(0);
      const lines = ran.stdout.trimEnd().split('\n');
      expect(lines, version).toHaveLength(1);
      expect(lines[0], version).toContain('skipped');
      expect(lines[0], version).toContain('build:ts7');
      expect(calls(), version).toEqual([]);
    }
  });

  it('tsc scripts match in README, page and example', () => {
    const example = (JSON.parse(read(`${SETUP}/tsc/package.json`)) as { scripts: Record<string, string> }).scripts;
    const readme = scriptsOfJsonBlocks(readmeTsc());
    const routes = { build: 'neosyringe-tsc-guard && tsc', 'build:ts7': 'neosyringe-check build' };
    for (const [name, command] of Object.entries(routes)) {
      expect(example[name], `example: ${name}`).toBe(command);
      expect(readme[name], `README: ${name}`).toBe(command);
    }
    expect(readme.prepare, 'README keeps the ts-patch prepare of 5.9 and 6').toBe('ts-patch install -s');
    // The page includes the package.json of the example and says which version runs which script.
    const runs = [...sectionOf(page('tsc'), 'Build and run').matchAll(/^npm run (\S+) +# (.+)$/gm)].map((match) => [match[1], match[2]]);
    expect(Object.fromEntries(runs), 'page: Build and run').toEqual({ build: 'TypeScript 5.9 and 6', 'build:ts7': 'TypeScript 7.1' });
    for (const file of ['README.md', 'docs/guide/setup/tsc.md', `${SETUP}/tsc/package.json`]) {
      expect(read(file), file).not.toContain('build:ts-patch');
    }
  });

  it('the 7.1 build command is named', () => {
    const sources = {
      'README.md': readmeTsc(),
      'packages/neosyringe/USAGE.md': read('packages/neosyringe/USAGE.md'),
      'packages/cli/README.md': read('packages/cli/README.md'),
    };
    for (const [file, text] of Object.entries(sources)) {
      const paragraphs = text.split(/\n\s*\n/).filter((paragraph) => paragraph.includes('neosyringe-check build'));
      expect(paragraphs.some((paragraph) => paragraph.includes('7.1')), `${file}: neosyringe-check build, for 7.1`).toBe(true);
      expect(text, `${file}: the package`).toContain('@djodjonx/neosyringe-cli');
    }
    // The README no longer sends 7.1 to the bundler plugin only.
    const onlyPlugin = sources['README.md'].split('\n').filter((line) => line.includes('bundler plugin') && !line.includes('neosyringe-check build'));
    expect(onlyPlugin).toEqual([]);
  });

  it('tsc page table per version', () => {
    expect(tableOf(page('tsc'))).toEqual([
      ['Command', 'TypeScript 5.9', 'TypeScript 6.0', 'TypeScript 7.1'],
      ['npm run build', 'builds', 'builds', 'refused'],
      ['npm run build:ts7', 'refused', 'refused', 'builds'],
      ['tsc', 'builds', 'builds', 'broken: exit 0, the program throws'],
    ]);
  });

  it('tsc page includes prepare.mjs', () => {
    expect(includesOf(page('tsc'))).toContain(`@/../${SETUP}/tsc/prepare.mjs`);
  });

  it('pages link the plugin options page', () => {
    for (const name of PAGES) {
      const text = page(name);
      expect(text, `${name}: Installation`).toContain('](/guide/installation)');
      expect(text, `${name}: plugin options`).toContain('](/api/plugin-options)');
    }
  });
});
