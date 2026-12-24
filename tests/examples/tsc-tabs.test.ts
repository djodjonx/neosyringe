import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { placeArchives } from '../ci/helpers/archives';

// Follows docs/guide/setup/tsc.md as a reader does, in one empty project per tab of its install block: the commands of the
// tab run with pnpm (each @djodjonx/* name replaced by the archive packed from this checkout), then the files of the page
// are copied in, then the commands of "Build and run" run. It needs the network and the built packages (`pnpm build`):
// it runs as `pnpm test:examples`.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PAGE = 'docs/guide/setup/tsc.md';
const EXAMPLE = 'examples/setup/tsc';
const MINUTES = 10 * 60 * 1000;
const TABS = ['TypeScript 5.9', 'TypeScript 6', 'TypeScript 7.1'] as const;
type Tab = (typeof TABS)[number];
const THROWS = 'useInterface<T>() called at runtime';
/** What a refused command of the table must say: the route that does build. */
const REFUSALS: Record<string, string[]> = {
  'npm run build': ['runs through the NeoSyringe bundler plugin or `neosyringe-check build` only'],
  'npm run build:ts7': ['neosyringe-check build runs on typescript 7.1 only', 'build with ts-patch'],
};

const scratch = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-tsc-tabs-')));
const store = path.join(scratch, 'store');

/** The environment of a reader's shell: no binary of this repository on PATH, so a command it lacks is not found. */
const env: NodeJS.ProcessEnv = {
  ...process.env,
  PATH: (process.env.PATH ?? '').split(path.delimiter).filter((entry) => !entry.startsWith(`${root}${path.sep}`)).join(path.delimiter),
  NODE_PATH: '',
  // ts-patch writes the TypeScript it patches in place: a hardlink would patch the store, and through it other projects.
  npm_config_package_import_method: 'copy',
  npm_config_store_dir: store,
  TSP_CACHE_DIR: path.join(scratch, 'tsp-cache'),
};

interface Run {
  command: string;
  status: number | null;
  output: string;
}

interface Project {
  dir: string;
  /** The install commands of the tab, then the commands of "Build and run", as they ran. */
  installed: Run[];
  built: Run[];
}

function run(command: string, cwd: string): Run {
  const ran = spawnSync('sh', ['-c', command], { cwd, encoding: 'utf8', env, maxBuffer: 128 * 1024 * 1024 });
  return { command, status: ran.status, output: `${ran.error?.message ?? ''}\n${ran.stdout}\n${ran.stderr}`.slice(-4000) };
}

function page(): string {
  return readFileSync(path.join(root, PAGE), 'utf8');
}

/** The command lines of a shell block, each with its trailing comment. */
function commandLines(block: string): { command: string; comment: string }[] {
  return block.split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('#'))
    .map((line) => {
      const [command = '', comment = ''] = line.split(/\s+#\s+/);
      return { command, comment };
    });
}

function installCommands(tab: Tab): string[] {
  const block = page().split(`\`\`\`bash [${tab}]\n`)[1]?.split('\n```')[0];
  expect(block, `${PAGE} has an install tab "${tab}"`).toBeDefined();
  return commandLines(block ?? '').map((line) => line.command);
}

function buildAndRun(): { command: string; comment: string }[] {
  const block = page().split('\n## Build and run\n')[1]?.split('```bash\n')[1]?.split('\n```')[0];
  expect(block, `${PAGE} has a shell block under "Build and run"`).toBeDefined();
  return commandLines(block ?? '');
}

/** The TypeScript line a tab is named after: `5.9`, `6` or `7.1`. */
function lineOf(tab: Tab): string {
  return tab.replace('TypeScript ', '');
}

/** Whether the comment of a command names the line of the tab. */
function names(comment: string, tab: Tab): boolean {
  return [...comment.matchAll(/\d+(?:\.\d+)?/g)].some((match) => match[0] === lineOf(tab));
}

/** The commands of "Build and run" for the line of the tab: those with no comment, and those whose comment names it. */
function commandsOfLine(tab: Tab): string[] {
  return buildAndRun()
    .filter(({ comment }) => comment === '' || names(comment, tab))
    .map(({ command }) => command);
}

/** The build command of the line of the tab: the one whose comment names it. */
function buildCommandOf(tab: Tab): string {
  const found = buildAndRun().find(({ comment }) => names(comment, tab));
  expect(found, `${PAGE} gives a build command for ${tab}`).toBeDefined();
  return found?.command ?? '';
}

function announced(): string {
  const line = /The last command prints `([^`]+)`/.exec(page())?.[1];
  expect(line, `${PAGE} announces the line of npm start`).toBeDefined();
  return line ?? '';
}

let archives: Record<string, string> | undefined;

/** One archive per public package of the checkout, packed once for the whole file. */
function archivesOfCommit(): Record<string, string> {
  if (archives !== undefined) return archives;
  const dir = path.join(scratch, 'archives');
  mkdirSync(dir, { recursive: true });
  const manifests = readdirSync(path.join(root, 'packages')).flatMap((folder) => {
    const file = path.join(root, 'packages', folder, 'package.json');
    if (!existsSync(file)) return [];
    const manifest = JSON.parse(readFileSync(file, 'utf8')) as { name: string; version: string; private?: boolean };
    return manifest.private === true ? [] : [{ folder, ...manifest }];
  });
  placeArchives(dir, process.env.NEOSYRINGE_CANDIDATE, root, manifests.map(({ folder }) => folder));
  archives = Object.fromEntries(manifests.map(({ name, version }) => [name, path.join(dir, `${name.replace('@', '').replace('/', '-')}-${version}.tgz`)]));
  return archives;
}

const projects = new Map<Tab, Project>();

/** Follows the page in an empty project for one tab. Once per tab. */
function follow(tab: Tab): Project {
  const known = projects.get(tab);
  if (known !== undefined) return known;
  const dir = path.join(scratch, tab.replace(/\W+/g, '-'));
  mkdirSync(dir);
  const packed = archivesOfCommit();
  // Overrides: the @djodjonx/* packages the commands do not name must come from the archives too, not from the registry.
  const overrides = Object.fromEntries(Object.entries(packed).map(([name, file]) => [name, `file:${file}`]));
  writeFileSync(path.join(dir, 'package.json'), `${JSON.stringify({ name: 'app', private: true, pnpm: { overrides } }, null, 2)}\n`);
  const installed = installCommands(tab).map((command) =>
    run(command.replace(/@djodjonx\/[\w-]+(?=\s|$)/g, (name) => `file:${packed[name] ?? name}`), dir));

  // The files of the page, after the install: the scripts of its package.json, not its dependencies.
  for (const file of ['tsconfig.json', 'prepare.mjs', 'src']) cpSync(path.join(root, EXAMPLE, file), path.join(dir, file), { recursive: true });
  const manifest = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')) as Record<string, unknown>;
  const { scripts } = JSON.parse(readFileSync(path.join(root, EXAMPLE, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
  writeFileSync(path.join(dir, 'package.json'), `${JSON.stringify({ ...manifest, scripts }, null, 2)}\n`);

  const built = commandsOfLine(tab).map((command) => run(command, dir));
  const project = { dir, installed, built };
  projects.set(tab, project);
  return project;
}

function installedOk(tab: Tab): Project {
  const project = follow(tab);
  for (const ran of project.installed) expect(ran.status, `${tab}: ${ran.command}\n${ran.output}`).toBe(0);
  return project;
}

/** The tab installs its TypeScript line, the commands of "Build and run" pass and `npm start` prints the announced line. */
function buildsAndPrints(tab: Tab): void {
  const { dir, built } = installedOk(tab);
  const { version } = JSON.parse(readFileSync(path.join(dir, 'node_modules/typescript/package.json'), 'utf8')) as { version: string };
  expect(version.startsWith(`${lineOf(tab)}.`), `${tab} installed typescript ${version}`).toBe(true);
  expect(readFileSync(path.join(dir, 'node_modules/.modules.yaml'), 'utf8'), 'the project uses the store of the scratch folder').toContain(store);
  const build = buildCommandOf(tab);
  expect(built.map((ran) => ran.command)).toContain(build);
  for (const ran of built) expect(ran.status, `${tab}: ${ran.command}\n${ran.output}`).toBe(0);
  expect(built.at(-1)?.command, 'the last command of the block starts the program').toBe('npm start');
  expect(built.at(-1)?.output).toContain(announced());
}

/** The rows of the command table of the page: the command, then one cell per tab, in the order of the tabs. */
function table(): { command: string; cells: string[] }[] {
  return [...page().matchAll(/^\| `([^`]+)` \|(.+)\|$/gm)].map((match) => ({
    command: match[1] ?? '',
    cells: (match[2] ?? '').split('|').map((cell) => cell.trim()),
  }));
}

/** What a command of the table does in a project, in the words of the table. */
function outcome(dir: string, command: string): string {
  // A stale dist would let `npm start` pass after a command that emits nothing.
  rmSync(path.join(dir, 'dist'), { recursive: true, force: true });
  // Bare `tsc` is the binary the project installed.
  const ran = run(command === 'tsc' ? 'node_modules/.bin/tsc' : command, dir);
  if (ran.status !== 0) {
    const route = REFUSALS[command];
    const names = route !== undefined && route.every((part) => ran.output.includes(part)) && !ran.output.includes('command not found');
    return names ? 'refused' : `failed with status ${String(ran.status)}: ${ran.output.trim()}`;
  }
  const started = run('npm start', dir);
  if (started.status === 0 && started.output.includes(announced())) return 'builds';
  if (started.status !== 0 && started.output.includes(THROWS)) return 'broken: exit 0, the program throws';
  return `exit 0, then npm start with status ${String(started.status)}: ${started.output.trim()}`;
}

afterAll(() => {
  rmSync(scratch, { recursive: true, force: true });
});

describe('the tsc setup page followed tab by tab', () => {
  it('the TypeScript 5.9 tab builds and prints the announced line while 7.1 is the newest', { timeout: MINUTES }, () => {
    buildsAndPrints('TypeScript 5.9');
  });

  it('the TypeScript 6 and 7.1 tabs build and print the announced line', { timeout: MINUTES }, () => {
    buildsAndPrints('TypeScript 6');
    buildsAndPrints('TypeScript 7.1');
  });

  it('the TypeScript 5.9 tab refuses the 7.1 build command and names ts-patch', { timeout: MINUTES }, () => {
    const { dir } = installedOk('TypeScript 5.9');
    const ran = run(buildCommandOf('TypeScript 7.1'), dir);
    expect(ran.status, ran.output).not.toBe(0);
    expect(ran.output).not.toContain('command not found');
    for (const part of REFUSALS['npm run build:ts7'] ?? []) expect(ran.output).toContain(part);
  });

  it('every tab gives the result of the table for each other command', { timeout: MINUTES }, () => {
    const expected: Record<string, string> = {};
    const observed: Record<string, string> = {};
    for (const [column, tab] of TABS.entries()) {
      const { dir } = installedOk(tab);
      for (const { command, cells } of table()) {
        if (command === buildCommandOf(tab)) continue;
        expected[`${tab}: ${command}`] = cells[column] ?? '';
        observed[`${tab}: ${command}`] = outcome(dir, command);
      }
    }
    expect(Object.keys(expected), 'two other commands of the table per tab').toHaveLength(6);
    expect(observed).toEqual(expected);
  });
});
