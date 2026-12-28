import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { placeArchives } from '../ci/helpers/archives';
import { commandsOf, followPage, pageSteps } from '../bun/page';
import { copyExample, execute, installedProblems, start, startRegistry, type Command, type Ran, type Registry } from '../ci/helpers/npm-registry';
import { findRuntime } from './binary';

/**
 * `examples/setup/deno` installed by `deno install` from a local registry that serves the packed packages, then run by its own
 * tasks. The runtime and its version choose the tests: Deno 2.8.3 and newer run the example, an older one refuses the direct
 * run, and Node is told apart: the example is not a Node project. On Node, the commands of the development page run the
 * quick start instead, on the packed packages installed by npm.
 */

const TIMEOUT = 300_000;
const ANSWER = '[LOG] Creating user: John Doe';
/** `cli` is served for `doctor`: the example does not install it. */
const PRODUCT = ['neosyringe', 'core', 'ui', 'unplugin', 'cli'];
const CLI = '@djodjonx/neosyringe-cli';
const PLUGIN = '@djodjonx/neosyringe-plugin';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const runtime = findRuntime();
const atLeast = (version: string): boolean => runtime.version.localeCompare(version, 'en', { numeric: true }) >= 0;

let scratch = '';
/** The real path of the binary that runs the suite's Deno: empty on Node. */
let suiteBinary = '';
let registry: Registry | undefined;

beforeAll(async () => {
  scratch = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-deno-example-')));
  mkdirSync(path.join(scratch, 'home'));
  if (runtime.name !== 'deno') return;
  // `NEOSYRINGE_RUNTIME_BIN` may be a link of npm, and `--allow-run=deno` covers only the binary that runs.
  const asked = await runtimeIn(scratch, ['eval', 'console.log(Deno.execPath())']);
  if (asked.status !== 0) throw new Error(said(asked));
  suiteBinary = realpathSync(asked.stdout.trim());
  const archives = path.join(scratch, 'archives');
  mkdirSync(archives);
  placeArchives(archives, process.env.NEOSYRINGE_CANDIDATE, root, PRODUCT);
  registry = await startRegistry(archives);
}, TIMEOUT);

afterAll(async () => {
  await registry?.close();
  if (scratch !== '') rmSync(scratch, { recursive: true, force: true });
});

function served(): Registry {
  if (registry === undefined) throw new Error('no registry');
  return registry;
}

const said = (ran: Ran): string => `exit ${String(ran.status)}\n${ran.stdout}\n${ran.stderr}`;

/** A command of the runtime of the suite in `cwd`, with a home and a cache of its own. */
function runtimeCommand(cwd: string, args: readonly string[]): Command {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HOME: path.join(scratch, 'home'),
    NPM_CONFIG_REGISTRY: registry?.url,
    DENO_DIR: path.join(scratch, 'deno'),
    DENO_NO_UPDATE_CHECK: '1',
    NODE_OPTIONS: '',
    NO_COLOR: '1',
  };
  // Deno forces colors when this is set, whatever its value.
  delete env.FORCE_COLOR;
  // The `deno` that a command finds in PATH is the one of the suite.
  if (suiteBinary !== '') env.PATH = `${path.dirname(suiteBinary)}${path.delimiter}${process.env.PATH ?? ''}`;
  return { command: runtime.path, args, cwd, env };
}

async function runtimeIn(cwd: string, args: readonly string[]): Promise<Ran> {
  return execute(runtimeCommand(cwd, args));
}

/** The example in a folder of its own that was empty, not installed yet. */
function copied(name: string): string {
  const directory = path.join(scratch, 'projects', name);
  copyExample(path.join(root, 'examples/setup/deno'), directory);
  expect(existsSync(path.join(directory, 'deno.json')), 'examples/setup/deno/deno.json exists').toBe(true);
  return directory;
}

async function install(directory: string): Promise<void> {
  const installed = await runtimeIn(directory, ['install']);
  expect(installed.status, `deno install\n${said(installed)}`).toBe(0);
}

async function task(directory: string, name: string): Promise<Ran> {
  const ran = await runtimeIn(directory, ['task', name]);
  expect(ran.status, `deno task ${name}\n${said(ran)}`).toBe(0);
  return ran;
}

interface DenoConfig {
  imports: Record<string, string>;
  tasks: Record<string, string>;
  nodeModulesDir?: string;
}

/** `deno.json` of `directory`, changed by `change`. */
function configure(directory: string, change: (config: DenoConfig) => void): void {
  const file = path.join(directory, 'deno.json');
  const config = JSON.parse(readFileSync(file, 'utf8')) as DenoConfig;
  change(config);
  writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`);
}

/** The text of `file` of `directory`, with `from` replaced by `to`. `from` must be in it. */
function rewrite(directory: string, file: string, from: string, to: string): void {
  const target = path.join(directory, file);
  const text = readFileSync(target, 'utf8');
  expect(text, `${file} holds ${from}`).toContain(from);
  writeFileSync(target, text.replaceAll(from, to));
}

/** The inline code of the `## Limits` of the Deno setup page that starts with `start`: a value a reader copies. */
function fromLimits(start: string): string {
  const page = readFileSync(path.join(root, 'docs/guide/setup/deno.md'), 'utf8');
  const limits = page.split(/^## /m).find((section) => section.startsWith('Limits\n')) ?? '';
  const found = [...limits.matchAll(/`([^`\n]+)`/g)].map((match) => match[1] ?? '').find((code) => code.startsWith(start));
  expect(found, `## Limits of the Deno page gives ${start}`).toBeDefined();
  return found ?? '';
}

/** `"key": "value"`, as the page writes an entry of `deno.json`. */
const entryOf = (code: string): Record<string, string> => JSON.parse(`{${code}}`) as Record<string, string>;

/** `deno task build` of `directory` fails: esbuild does not find `specifier`. */
async function buildDoesNotResolve(directory: string, specifier: string): Promise<void> {
  const ran = await runtimeIn(directory, ['task', 'build']);
  expect(ran.status, said(ran)).not.toBe(0);
  expect(ran.stderr).toContain(`Could not resolve "${specifier}"`);
}

/** The `tsconfig.json` of `directory` and of each folder above it, and the `node_modules` of `directory`. */
function tsconfigAndModules(directory: string): string[] {
  const found = [path.join(directory, 'node_modules')];
  for (let folder = directory; ; folder = path.dirname(folder)) {
    found.push(path.join(folder, 'tsconfig.json'));
    if (folder === path.dirname(folder)) return found.filter((file) => existsSync(file));
  }
}

const NODE_USER = "name: 'John Doe'";

/** The `bash` lines of the Node section of the development page: its run command and its watch command. */
function developmentCommand(watch: boolean): string[] {
  const file = path.join(root, 'docs/guide/setup/development.md');
  const markdown = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const section = markdown.split(/^## /m).find((part) => part.startsWith('Node without a build\n')) ?? '';
  const lines = [...section.matchAll(/^```bash\n([\s\S]*?)^```$/gm)].flatMap((match) => (match[1] ?? '').split('\n'));
  const found = lines.find((line) => line.startsWith('node ') && line.includes(' --watch ') === watch);
  expect(found, `the development page gives the ${watch ? 'watch' : 'run'} command`).toBeDefined();
  return (found ?? '').split(' ').slice(1);
}

/** The text the development page gives for a failure: it must hold `said`. */
function stated(said: string): string {
  const file = path.join(root, 'docs/guide/setup/development.md');
  expect(existsSync(file) ? readFileSync(file, 'utf8') : '', `the development page states ${said}`).toContain(`\`${said}\``);
  return said;
}

/** A project that installed the packed packages with npm, and the folders of its cases, which find its `node_modules`. */
function developmentProjects(): { project: (name: string) => string; node: (directory: string, args: readonly string[]) => Command } {
  let app = '';
  let packed: Registry | undefined;

  beforeAll(async () => {
    const archives = path.join(scratch, 'node-archives');
    mkdirSync(archives);
    placeArchives(archives, process.env.NEOSYRINGE_CANDIDATE, root, PRODUCT);
    packed = await startRegistry(archives);
    app = path.join(scratch, 'node-app');
    mkdirSync(app);
    const manifest = {
      private: true,
      type: 'module',
      dependencies: { '@djodjonx/neosyringe': 'latest' },
      devDependencies: { [PLUGIN]: 'latest', typescript: '6.0.3' },
    };
    writeFileSync(path.join(app, 'package.json'), JSON.stringify(manifest));
    writeFileSync(path.join(scratch, 'npmrc'), '');
    const installed = await execute({
      command: 'npm',
      args: ['install', '--no-audit', '--no-fund', '--registry', packed.url, '--cache', path.join(scratch, 'npm-cache'), '--userconfig', path.join(scratch, 'npmrc')],
      cwd: app,
      env: { ...process.env },
    });
    expect(installed.status, `npm install\n${said(installed)}`).toBe(0);
  }, TIMEOUT);

  afterAll(async () => {
    await packed?.close();
  });

  return {
    /** The quick start with extensions in its imports, as the page shows it. */
    project: (name) => {
      const directory = path.join(app, 'cases', name);
      mkdirSync(directory, { recursive: true });
      cpSync(path.join(root, 'examples/setup/deno/src'), path.join(directory, 'src'), { recursive: true });
      writeFileSync(path.join(directory, 'package.json'), JSON.stringify({ type: 'module' }));
      const compilerOptions = { target: 'ES2022', module: 'ESNext', moduleResolution: 'bundler', allowImportingTsExtensions: true, noEmit: true, strict: true, skipLibCheck: true, paths: { '@/*': ['./src/*'] } };
      writeFileSync(path.join(directory, 'tsconfig.json'), JSON.stringify({ compilerOptions, include: ['src'] }));
      return directory;
    },
    node: (directory, args) => {
      const env: NodeJS.ProcessEnv = { ...process.env, NODE_OPTIONS: '', NO_COLOR: '1' };
      delete env.FORCE_COLOR;
      delete env.NODE_PATH;
      return { command: runtime.path, args, cwd: directory, env };
    },
  };
}

if (runtime.name === 'deno') {
  describe(`the Deno example on Deno ${runtime.version}`, () => {
    it('deno install puts the packed plugin', async () => {
      const directory = copied('installed');

      await install(directory);

      // With no `node_modules`, the packages are in the cache of Deno, under one folder per registry.
      const cache = path.join(scratch, 'deno/npm');
      for (const [name, archive] of Object.entries(served().archives).filter(([packed]) => packed !== CLI)) {
        const found = (existsSync(cache) ? readdirSync(cache) : [])
          .map((host) => path.join(cache, host, name))
          .filter((folder) => existsSync(folder))
          .flatMap((folder) => readdirSync(folder, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => path.join(folder, entry.name)));
        expect(found, `${name}: installed once`).toHaveLength(1);
        expect(installedProblems(found[0] ?? '', archive, path.join(scratch, 'extracted', name)), name).toEqual([]);
      }
      expect(Object.keys(served().archives)).toContain(PLUGIN);
    }, TIMEOUT);

    if (atLeast('2.8.3')) {
      it('every task of the example runs with no tsconfig.json', async () => {
        const directory = copied('tasks');
        await install(directory);

        await task(directory, 'build');
        expect((await task(directory, 'start')).stdout, 'deno task start').toContain(ANSWER);
        expect((await task(directory, 'dev')).stdout, 'deno task dev').toContain(ANSWER);
        expect((await task(directory, 'test')).stdout, 'deno task test').toMatch(/\b1 passed\b/);
        expect(tsconfigAndModules(directory), 'no tsconfig.json, no node_modules').toEqual([]);
      }, TIMEOUT);

      it('following the Deno page with no tsconfig.json prints the service', async () => {
        const steps = pageSteps(root, 'deno');
        expect(commandsOf(steps), 'the commands of the Deno page').toEqual(expect.arrayContaining(['deno task build', 'deno task start', 'deno task dev', 'deno task test']));
        const directory = path.join(scratch, 'projects/page');
        // The commands of the page call `deno`: it is the Deno of the suite, as in the shell of a user who installed it.
        const shell = (line: string): Command => ({ ...runtimeCommand(directory, []), command: 'sh', args: ['-c', line] });
        expect((await execute({ ...shell('deno --version'), cwd: scratch })).stdout, 'the deno of the shell').toContain(`deno ${runtime.version} `);

        const ran = await followPage(steps, directory, shell);

        expect(ran.get('deno task dev')?.stdout, 'deno task dev').toContain(ANSWER);
        expect(ran.get('deno task start')?.stdout, 'deno task start').toContain(ANSWER);
        expect(ran.get('deno task test')?.stdout, 'deno task test').toMatch(/\b1 passed\b/);
        expect(tsconfigAndModules(directory), 'no tsconfig.json, no node_modules').toEqual([]);
      }, TIMEOUT);

      it('the build of an npm class needs nodeModulesDir, dev does not', async () => {
        const directory = copied('npm-class');
        configure(directory, (config) => { config.imports.commander = 'npm:commander@12.1.0'; });
        writeFileSync(path.join(directory, 'src/container.ts'), `import { defineBuilderConfig } from '@djodjonx/neosyringe';
import { Command } from 'commander';

export const container = defineBuilderConfig({
  name: 'AppContainer',
  injections: [{ token: Command, useFactory: true, dependencies: [], provider: () => new Command('from-commander') }]
});
`);
        writeFileSync(path.join(directory, 'src/main.ts'), `import { Command } from 'commander';
import { container } from './container.ts';

console.log(container.resolve(Command).name());
`);
        await install(directory);

        expect((await task(directory, 'dev')).stdout).toBe('from-commander\n');
        expect(tsconfigAndModules(directory), 'no tsconfig.json, no node_modules').toEqual([]);
        const without = await runtimeIn(directory, ['task', 'build']);
        expect(without.status, said(without)).not.toBe(0);
        expect(without.stderr).toContain('Could not resolve "commander"');

        configure(directory, (config) => { config.nodeModulesDir = 'auto'; });
        await install(directory);

        await task(directory, 'build');
      }, TIMEOUT);

      it('an alias builds with the alias of the page', async () => {
        const directory = copied('alias');
        rewrite(directory, 'src/main.ts', "from './", "from '@app/");
        rewrite(directory, 'src/container.ts', "from './", "from '@app/");
        configure(directory, (config) => { Object.assign(config.imports, entryOf(fromLimits('"@app/": '))); });
        await install(directory);
        await buildDoesNotResolve(directory, '@app/container.ts');

        rewrite(directory, 'build.ts', '  bundle: true,\n', `  bundle: true,\n  ${fromLimits('alias: ')},\n`);
        await task(directory, 'build');

        expect((await task(directory, 'start')).stdout, 'deno task start').toContain(ANSWER);
      }, TIMEOUT);

      it('a JSR import builds with the values of the page', async () => {
        const directory = copied('jsr');
        configure(directory, (config) => { config.imports['@std/text'] = 'jsr:@std/text@^1.0.0'; });
        rewrite(directory, 'src/main.ts', "createUser('John Doe')", "createUser(toPascalCase('john doe'))");
        rewrite(directory, 'src/main.ts', '// main.ts\n', "// main.ts\nimport { toPascalCase } from '@std/text';\n");
        await install(directory);
        await buildDoesNotResolve(directory, '@std/text');

        configure(directory, (config) => {
          Object.assign(config.imports, entryOf(fromLimits('"@std/text": ')));
          Object.assign(config, entryOf(fromLimits('"nodeModulesDir": ')));
        });
        writeFileSync(path.join(directory, '.npmrc'), `${fromLimits('@jsr:registry=')}\n`);
        rewrite(directory, 'build.ts', '  bundle: true,\n', `  bundle: true,\n  alias: { ${fromLimits("'@std/text': ")} },\n`);
        await install(directory);
        await task(directory, 'build');

        expect((await task(directory, 'start')).stdout, 'deno task start').toContain('[LOG] Creating user: JohnDoe');
      }, TIMEOUT);

      it('a linked deno runs the unchanged tasks', async () => {
        const directory = copied('linked');
        await install(directory);
        const links = path.join(scratch, 'links');
        mkdirSync(links);
        symlinkSync(suiteBinary, path.join(links, 'deno'));

        for (const name of ['dev', 'test']) {
          const command = runtimeCommand(directory, ['task', name]);
          const ran = await execute({ ...command, command: path.join(links, 'deno'), env: { ...command.env, PATH: `${links}${path.delimiter}${command.env.PATH ?? ''}` } });

          expect(ran.status, `deno task ${name}\n${said(ran)}`).toBe(0);
          expect(ran.stdout, `deno task ${name}`).toContain(name === 'dev' ? ANSWER : '1 passed');
        }
      }, TIMEOUT);

      it('doctor reports no error on the example', async () => {
        const directory = copied('doctor');
        await install(directory);

        const ran = await runtimeIn(directory, ['run', '-A', `npm:${CLI}`, 'doctor']);

        expect(ran.stdout, said(ran)).not.toMatch(/^ERROR/m);
        expect(ran.stdout).toMatch(/^ok\s+typescript: /m);
        expect(ran.stdout).toMatch(/^ok\s+neosyringe-packages: /m);
        expect(ran.status, said(ran)).toBe(0);
        expect(tsconfigAndModules(directory), 'no tsconfig.json, no node_modules').toEqual([]);
      }, TIMEOUT);
    } else {
      it('an old Deno refuses the direct run of the example', async () => {
        const directory = copied('refused');
        await install(directory);

        const ran = await runtimeIn(directory, ['task', 'dev']);

        expect(ran.status, said(ran)).not.toBe(0);
        expect(ran.stderr).toContain('needs Deno 2.8.3');
        expect(ran.stdout).not.toContain(ANSWER);
      }, TIMEOUT);
    }
  });
} else {
  describe(`the Deno example on Node ${runtime.version}`, () => {
    it('the example is for Deno, not Node', async () => {
      const directory = copied('node');
      expect(existsSync(path.join(directory, 'package.json')), 'no package.json').toBe(false);

      const ran = await runtimeIn(directory, ['src/main.ts']);

      // Node 22.18.0 and newer strip the types and then find no installed package. An older one does not read the file.
      expect(ran.status, said(ran)).not.toBe(0);
      if (atLeast('22.18.0')) {
        expect(ran.stderr).toContain('ERR_MODULE_NOT_FOUND');
        expect(ran.stderr).toContain("Cannot find package '@djodjonx/neosyringe'");
      } else expect(ran.stderr).toContain('ERR_UNKNOWN_FILE_EXTENSION');
      expect(ran.stdout).toBe('');
    }, TIMEOUT);
  });

  describe(`the development page on Node ${runtime.version}`, () => {
    const { project, node } = developmentProjects();

    if (atLeast('22.18.0')) {
      it('the command of the development page runs the quick start', async () => {
        const args = developmentCommand(false);

        const ran = await execute(node(project('run'), args));

        expect(ran.status, said(ran)).toBe(0);
        expect(ran.stdout).toContain(ANSWER);
        expect(ran.stdout).toContain(NODE_USER);
      }, TIMEOUT);

      it('the watch command of the page runs again after an edit', async () => {
        const args = developmentCommand(true);
        const directory = project('watch');
        const watcher = start(node(directory, args));
        try {
          await watcher.printed(ANSWER);
          // The watcher has its watch once the first run has ended.
          await watcher.printed('Completed running');

          rewrite(directory, 'src/main.ts', "createUser('John Doe')", "createUser('Jane Doe')");

          // The user is printed after the log line: wait for it.
          await watcher.printed("name: 'Jane Doe'");
          expect(watcher.output()).toContain('[LOG] Creating user: Jane Doe');
        } finally {
          await watcher.stop();
        }
      }, TIMEOUT);

      it('an import without its extension fails with the error of the page', async () => {
        const args = developmentCommand(false);
        const directory = project('extension');
        rewrite(directory, 'src/main.ts', "from './container.ts'", "from './container'");

        const ran = await execute(node(directory, args));

        expect(ran.status, said(ran)).not.toBe(0);
        expect(ran.stderr).toContain('ERR_MODULE_NOT_FOUND');
        expect(ran.stderr).toContain(stated('Cannot find module'));
        expect(ran.stderr).toContain(`${path.join(directory, 'src/container')}'`);
        expect(ran.stdout).not.toContain(ANSWER);
      }, TIMEOUT);

      // The first sample of the registering page declares its field in the constructor.
      it('a parameter property fails with the error of the page', async () => {
        const args = developmentCommand(false);
        const directory = project('parameter-property');
        rewrite(directory, 'src/services/user.service.ts', '  private logger: ILogger;\n\n  constructor(logger: ILogger) {\n    this.logger = logger;\n  }', '  constructor(private logger: ILogger) {}');

        const ran = await execute(node(directory, args));

        expect(ran.status, said(ran)).not.toBe(0);
        expect(ran.stderr).toContain('parameter property is not supported');
        expect(ran.stderr).toContain(stated('ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX'));
        expect(ran.stdout).not.toContain(ANSWER);
      }, TIMEOUT);

      it('a tsconfig path alias fails with the error of the page', async () => {
        const args = developmentCommand(false);
        const directory = project('alias');
        rewrite(directory, 'src/main.ts', "from './container.ts'", "from '@/container.ts'");

        const ran = await execute(node(directory, args));

        expect(ran.status, said(ran)).not.toBe(0);
        expect(ran.stderr).toContain('ERR_MODULE_NOT_FOUND');
        expect(ran.stderr).toContain(stated('Cannot find package'));
        expect(ran.stderr).toContain('@/container.ts');
        expect(ran.stdout).not.toContain(ANSWER);
      }, TIMEOUT);
    } else {
      it('an older Node refuses the command of the development page', async () => {
        const args = developmentCommand(false);

        const ran = await execute(node(project('refused'), args));

        expect(ran.status, said(ran)).not.toBe(0);
        expect(ran.stderr).toContain('needs Node 22.18.0');
        expect(ran.stdout).not.toContain('John Doe');
      }, TIMEOUT);
    }
  });
}
