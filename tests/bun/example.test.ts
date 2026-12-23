import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { placeArchives } from '../ci/helpers/archives';
import { copyExample, execute, installedProblems, start, startRegistry, type Command, type Ran, type Registry } from '../ci/helpers/npm-registry';
import { findBun } from './binary';
import { commandsOf, followPage, pageSteps } from './page';

/**
 * `examples/setup/bun` installed by `bun install` from a local registry that serves the packed packages, then run by its own
 * scripts. The version of the binary chooses the tests: Bun 1.5.0 and newer run the preload of the example, an older one is
 * refused by it.
 */

const TIMEOUT = 300_000;
const ANSWER = '[LOG] Creating user: John Doe';
const PRODUCT = ['neosyringe', 'core', 'ui', 'unplugin'];

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const bun = findBun();

let scratch = '';
let registry: Registry | undefined;

beforeAll(async () => {
  scratch = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-bun-example-')));
  const archives = path.join(scratch, 'archives');
  mkdirSync(archives);
  mkdirSync(path.join(scratch, 'home'));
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

/** A command of the Bun of the suite, with a home and a cache of its own. */
function bunCommand(cwd: string, args: readonly string[]): Command {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    // The scripts of the example call `bun`: it is the Bun of the suite, as in the shell of a user who installed it.
    PATH: `${path.dirname(bun.path)}${path.delimiter}${process.env.PATH ?? ''}`,
    HOME: path.join(scratch, 'home'),
    XDG_CONFIG_HOME: path.join(scratch, 'home'),
    NPM_CONFIG_REGISTRY: served().url,
    BUN_INSTALL_CACHE_DIR: path.join(scratch, 'cache'),
    NODE_OPTIONS: '',
    NO_COLOR: '1',
  };
  delete env.FORCE_COLOR;
  return { command: bun.path, args, cwd, env };
}

const said = (ran: Ran): string => `exit ${String(ran.status)}\n${ran.stdout}\n${ran.stderr}`;

async function bunIn(cwd: string, args: readonly string[]): Promise<Ran> {
  return execute(bunCommand(cwd, args));
}

/** The example in a folder of its own that was empty, not installed yet. */
function copied(name: string): string {
  const directory = path.join(scratch, 'projects', name);
  copyExample(path.join(root, 'examples/setup/bun'), directory);
  expect(existsSync(path.join(directory, 'package.json')), 'examples/setup/bun/package.json exists').toBe(true);
  return directory;
}

async function install(directory: string): Promise<void> {
  const installed = await bunIn(directory, ['install']);
  expect(installed.status, `bun install\n${said(installed)}`).toBe(0);
}

async function script(directory: string, name: string): Promise<Ran> {
  const ran = await bunIn(directory, ['run', name]);
  expect(ran.status, `bun run ${name}\n${said(ran)}`).toBe(0);
  return ran;
}

const [major = 0, minor = 0] = bun.version.split('.').map(Number);
const preloads = major > 1 || (major === 1 && minor >= 5);

describe(`the Bun example on Bun ${bun.version}`, () => {
  it('bun install puts the packed plugin', async () => {
    const directory = copied('installed');

    await install(directory);

    for (const [name, archive] of Object.entries(served().archives)) {
      const installed = path.join(directory, 'node_modules', name);
      expect(installedProblems(installed, archive, path.join(scratch, 'extracted', name)), name).toEqual([]);
    }
    expect(Object.keys(served().archives)).toContain('@djodjonx/neosyringe-plugin');
  }, TIMEOUT);

  if (preloads) {
    it('installs and runs every script of the example', async () => {
      const directory = copied('scripts');
      await install(directory);

      await script(directory, 'build');
      expect((await script(directory, 'start')).stdout, 'bun run start').toContain(ANSWER);
      expect((await script(directory, 'dev')).stdout, 'bun run dev').toContain(ANSWER);
      expect((await script(directory, 'test')).stderr, 'bun run test').toMatch(/\b1 pass\b/);
    }, TIMEOUT);

    it('following the Bun page prints the service', async () => {
      const steps = pageSteps(root, 'bun');
      expect(commandsOf(steps), 'the commands of the Bun page').toEqual(expect.arrayContaining(['bun run build', 'bun run start', 'bun run dev', 'bun run test']));
      const directory = path.join(scratch, 'projects/page');

      const ran = await followPage(steps, directory, (line) => ({ ...bunCommand(directory, []), command: 'sh', args: ['-c', line] }));

      const plugin = '@djodjonx/neosyringe-plugin';
      expect(installedProblems(path.join(directory, 'node_modules', plugin), served().archives[plugin] ?? '', path.join(scratch, 'extracted-page')), 'the packed plugin').toEqual([]);
      expect(ran.get('bun run dev')?.stdout, 'bun run dev').toContain(ANSWER);
      expect(ran.get('bun run start')?.stdout, 'bun run start').toContain(ANSWER);
      expect(ran.get('bun run test')?.stderr, 'bun run test').toMatch(/\b1 pass\b/);
    }, TIMEOUT);

    it('watch restarts on a service file, not on the container', async () => {
      const directory = copied('watched');
      await install(directory);
      const service = path.join(directory, 'src/services/user.service.ts');
      const container = path.join(directory, 'src/container.ts');
      const source = readFileSync(service, 'utf8');
      const watched = start(bunCommand(directory, ['--watch', '--no-clear-screen', 'src/main.ts']));
      try {
        await watched.printed(ANSWER);

        writeFileSync(service, source.replace('Creating user', 'Adding user'));
        await watched.printed('[LOG] Adding user: John Doe');

        writeFileSync(container, readFileSync(container, 'utf8').replace("name: 'AppContainer'", "name: 'Renamed'"));
        // Time for the restart that must not come: the next change of the service shows that the watcher still works.
        await sleep(3_000);
        writeFileSync(service, source.replace('Creating user', 'Updating user'));
        await watched.printed('[LOG] Updating user: John Doe');

        const runs = watched.output().split('\n').filter((line) => line.endsWith('user: John Doe'));
        expect(runs).toEqual([ANSWER, '[LOG] Adding user: John Doe', '[LOG] Updating user: John Doe']);
      } finally {
        await watched.stop();
      }
    }, TIMEOUT);
  } else {
    it('an old Bun stops on the preload and names 1.5.0', async () => {
      const directory = copied('refused');
      await install(directory);

      for (const name of ['build', 'dev']) {
        const ran = await bunIn(directory, ['run', name]);

        expect(ran.status, `bun run ${name}\n${said(ran)}`).not.toBe(0);
        expect(ran.stderr, `bun run ${name}`).toContain('1.5.0');
        expect(ran.stdout, `bun run ${name}`).not.toContain(ANSWER);
      }
    }, TIMEOUT);

    it('an old Bun without bunfig.toml builds and runs the bundle', async () => {
      const directory = copied('bundled');
      rmSync(path.join(directory, 'bunfig.toml'));
      await install(directory);

      await script(directory, 'build');

      expect((await script(directory, 'start')).stdout, 'bun run start').toContain(ANSWER);
    }, TIMEOUT);
  }
});
