import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { placeArchives } from '../ci/helpers/archives';
import { commandsOf, followPage, pageSteps } from '../bun/page';
import { copyExample, execute, installedProblems, startRegistry, type Command, type Ran, type Registry } from '../ci/helpers/npm-registry';
import { findRuntime } from './binary';

/**
 * `examples/setup/deno` installed by `deno install` from a local registry that serves the packed packages, then run by its own
 * tasks. The runtime and its version choose the tests: Deno 2.8.3 and newer run the example, an older one refuses the direct
 * run, and Node is told apart: the example is not a Node project.
 */

const TIMEOUT = 300_000;
const ANSWER = '[LOG] Creating user: John Doe';
const PRODUCT = ['neosyringe', 'core', 'ui', 'unplugin'];
const PLUGIN = '@djodjonx/neosyringe-plugin';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const runtime = findRuntime();
const atLeast = (version: string): boolean => runtime.version.localeCompare(version, 'en', { numeric: true }) >= 0;

let scratch = '';
let registry: Registry | undefined;

beforeAll(async () => {
  scratch = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-deno-example-')));
  mkdirSync(path.join(scratch, 'home'));
  if (runtime.name !== 'deno') return;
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

/** `deno.json` of `directory`, changed by `change`. */
function configure(directory: string, change: (config: { imports: Record<string, string>; nodeModulesDir?: string }) => void): void {
  const file = path.join(directory, 'deno.json');
  const config = JSON.parse(readFileSync(file, 'utf8')) as { imports: Record<string, string>; nodeModulesDir?: string };
  change(config);
  writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`);
}

if (runtime.name === 'deno') {
  describe(`the Deno example on Deno ${runtime.version}`, () => {
    it('deno install puts the packed plugin', async () => {
      const directory = copied('installed');

      await install(directory);

      // With no `node_modules`, the packages are in the cache of Deno, under one folder per registry.
      const cache = path.join(scratch, 'deno/npm');
      for (const [name, archive] of Object.entries(served().archives)) {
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
      it('installs and runs every task of the example', async () => {
        const directory = copied('tasks');
        await install(directory);

        await task(directory, 'build');
        expect((await task(directory, 'start')).stdout, 'deno task start').toContain(ANSWER);
        expect((await task(directory, 'dev')).stdout, 'deno task dev').toContain(ANSWER);
        expect((await task(directory, 'test')).stdout, 'deno task test').toMatch(/\b1 passed\b/);
      }, TIMEOUT);

      it('following the Deno page prints the service', async () => {
        const steps = pageSteps(root, 'deno');
        expect(commandsOf(steps), 'the commands of the Deno page').toEqual(expect.arrayContaining(['deno task build', 'deno task start', 'deno task dev', 'deno task test']));
        const directory = path.join(scratch, 'projects/page');
        // The commands of the page call `deno`: it is the Deno of the suite, as in the shell of a user who installed it.
        const shell = (line: string): Command => {
          const command = runtimeCommand(directory, []);
          return { ...command, command: 'sh', args: ['-c', line], env: { ...command.env, PATH: `${path.dirname(runtime.path)}${path.delimiter}${process.env.PATH ?? ''}` } };
        };
        expect((await execute({ ...shell('deno --version'), cwd: scratch })).stdout, 'the deno of the shell').toContain(`deno ${runtime.version} `);

        const ran = await followPage(steps, directory, shell);

        expect(ran.get('deno task dev')?.stdout, 'deno task dev').toContain(ANSWER);
        expect(ran.get('deno task start')?.stdout, 'deno task start').toContain(ANSWER);
        expect(ran.get('deno task test')?.stdout, 'deno task test').toMatch(/\b1 passed\b/);
      }, TIMEOUT);

      it('an npm class token needs nodeModulesDir', async () => {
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

        const without = await runtimeIn(directory, ['task', 'dev']);

        expect(without.status, said(without)).not.toBe(0);
        expect(without.stderr).toContain('NEO_TOKEN_UNSUPPORTED');

        configure(directory, (config) => { config.nodeModulesDir = 'auto'; });
        await install(directory);

        expect((await task(directory, 'dev')).stdout).toBe('from-commander\n');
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
}
