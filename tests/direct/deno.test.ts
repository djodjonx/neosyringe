import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { placeArchives } from '../ci/helpers/archives';
import { execute, startRegistry, type Ran, type Registry } from '../ci/helpers/npm-registry';
import { findRuntime } from './binary';

/**
 * A project configured only by `deno.json`, with no `node_modules`, run by the real Deno on the packed packages served by a
 * local registry: the direct run, an esbuild build and its bundle, and `neosyringe-check` on Deno and on Node. JSR packages
 * come from jsr.io. A Deno older than 2.8.3 refuses such a project; on Node only the missing `deno` command is checked.
 */

const TIMEOUT = 300_000;
const PRODUCT = ['neosyringe', 'core', 'ui', 'unplugin', 'cli'];
const HOOK = ['--import', 'npm:@djodjonx/neosyringe-plugin/register', '--allow-read', '--allow-env', '--no-prompt'];

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const nodeCheck = path.join(root, 'packages/cli/dist/index.mjs');
const runtime = findRuntime();
const atLeast = (version: string): boolean => runtime.version.localeCompare(version, 'en', { numeric: true }) >= 0;

let scratch = '';
/** The binary that runs the suite's Deno, as it says itself: empty on Node. */
let suiteBinary = '';
let registry: Registry | undefined;

beforeAll(async () => {
  scratch = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-deno-json-')));
  mkdirSync(path.join(scratch, 'home'));
  mkdirSync(path.join(scratch, 'empty'));
  if (runtime.name !== 'deno') return;
  // `NEOSYRINGE_RUNTIME_BIN` may be a launcher of npm, and `--allow-run=deno` covers only the binary that runs.
  const asked = await execute({ command: runtime.path, args: ['eval', 'console.log(Deno.execPath())'], cwd: scratch, env: environment() });
  if (asked.status !== 0) throw new Error(said(asked));
  suiteBinary = asked.stdout.trim();
  const archives = path.join(scratch, 'archives');
  mkdirSync(archives);
  placeArchives(archives, process.env.NEOSYRINGE_CANDIDATE, root, PRODUCT);
  registry = await startRegistry(archives);
}, TIMEOUT);

afterAll(async () => {
  await registry?.close();
  if (scratch !== '') rmSync(scratch, { recursive: true, force: true });
});

function environment(searched?: string): NodeJS.ProcessEnv {
  const suite = suiteBinary === '' ? '' : `${path.dirname(suiteBinary)}${path.delimiter}`;
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: searched ?? `${suite}${process.env.PATH ?? ''}`,
    HOME: path.join(scratch, 'home'),
    NPM_CONFIG_REGISTRY: registry?.url,
    DENO_DIR: path.join(scratch, 'deno'),
    DENO_NO_UPDATE_CHECK: '1',
    NODE_OPTIONS: '',
    NO_COLOR: '1',
  };
  // Deno forces colors when this is set, whatever its value.
  delete env.FORCE_COLOR;
  return env;
}

const onDeno = (cwd: string, args: readonly string[], searched?: string): Promise<Ran> =>
  execute({ command: runtime.path, args, cwd, env: environment(searched) });

const direct = (cwd: string, extra: readonly string[] = ['--allow-run=deno'], searched?: string): Promise<Ran> =>
  onDeno(cwd, ['run', ...HOOK, ...extra, 'src/main.ts'], searched);
const build = (cwd: string, script = 'build.ts'): Promise<Ran> => onDeno(cwd, ['run', '--allow-read', '--allow-env', '--allow-run', '--allow-write', script]);
const bundled = (cwd: string): Promise<Ran> => onDeno(cwd, ['run', '--allow-read', '--allow-env', '--no-prompt', 'dist/out.js']);
const checkOnDeno = (cwd: string): Promise<Ran> => onDeno(cwd, ['run', '-A', 'npm:@djodjonx/neosyringe-cli']);
const checkOnNode = (cwd: string, searched?: string): Promise<Ran> =>
  execute({ command: process.execPath, args: [nodeCheck], cwd, env: environment(searched) });

const said = (ran: Ran): string => `exit ${String(ran.status)}\n${ran.stdout}\n${ran.stderr}`;

const IMPORTS: Readonly<Record<string, string>> = {
  '@djodjonx/neosyringe': 'npm:@djodjonx/neosyringe',
  '@djodjonx/neosyringe-plugin': 'npm:@djodjonx/neosyringe-plugin',
  typescript: 'npm:typescript@~6.0.3',
  esbuild: 'npm:esbuild@0.27.2',
  '@std/http': 'jsr:@std/http@^1.0.0',
  commander: 'npm:commander@12.1.0',
  '@app/': './src/',
};

const OPTIONS = `bundle: true, outfile: 'dist/out.js', format: 'esm', platform: 'node', logLevel: 'silent', alias: { '@app': './src' },
  external: ['jsr:*', 'npm:*', '@std/*', '@djodjonx/*', 'commander', 'pick']`;

const BUILD = `import * as esbuild from 'esbuild';
import { neoSyringePlugin } from '@djodjonx/neosyringe-plugin';

await esbuild.build({ entryPoints: ['src/main.ts'], ${OPTIONS}, plugins: [neoSyringePlugin.esbuild()] });
`;

/** A class of the project, one of JSR or one of npm, injected in `Report`. */
const KINDS = {
  own: {
    prints: 'own Logger',
    service: `export interface ILogger { log(message: string): string }
export class Logger implements ILogger { log(message: string): string { return message + ' ' + this.constructor.name; } }
export class Report { constructor(private readonly logger: ILogger) {} run(): string { return this.logger.log('own'); } }
`,
    imports: "import { type ILogger, Logger, Report } from '@app/report.ts';",
    injections: '{ token: useInterface<ILogger>(), provider: Logger }, { token: Report }',
  },
  jsr: {
    prints: 'jsr UserAgent TextLineStream',
    service: `import { UserAgent } from '@std/http/user-agent';
import { TextLineStream } from 'jsr:@std/streams@^1.0.0';
export class Report {
  constructor(private readonly agent: UserAgent, private readonly lines: TextLineStream) {}
  run(): string { return 'jsr ' + this.agent.constructor.name + ' ' + this.lines.constructor.name; }
}
`,
    imports: `import { UserAgent } from '@std/http/user-agent';
import { TextLineStream } from 'jsr:@std/streams@^1.0.0';
import { Report } from './report.ts';`,
    injections: '{ token: UserAgent, provider: () => new UserAgent(null), dependencies: [] }, { token: TextLineStream, provider: () => new TextLineStream(), dependencies: [] }, { token: Report }',
  },
  npm: {
    prints: 'npm Command Argument',
    service: `import { Command } from 'commander';
import { Argument } from 'npm:commander@12.1.0';
export class Report {
  constructor(private readonly command: Command, private readonly argument: Argument) {}
  run(): string { return 'npm ' + this.command.constructor.name + ' ' + this.argument.constructor.name; }
}
`,
    imports: `import { Command } from 'commander';
import { Argument } from 'npm:commander@12.1.0';
import { Report } from './report.ts';`,
    injections: "{ token: Command, provider: () => new Command('app'), dependencies: [] }, { token: Argument, provider: () => new Argument('<file>'), dependencies: [] }, { token: Report }",
  },
} as const;

type Kind = keyof typeof KINDS;

const containerOf = (imports: string, injections: string): string =>
  `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';\n${imports}\nexport const container = defineBuilderConfig({ name: 'App', injections: [${injections}] });\n`;

/** What a user runs first: the packages of the import map, at their versions, in the cache and in `deno.lock`. */
async function installed(directory: string): Promise<string> {
  const ran = await onDeno(directory, ['install']);
  expect(ran.status, `deno install\n${said(ran)}`).toBe(0);
  return directory;
}

/** A project with a `deno.json` and the service of `kind`, and no `package.json` nor `tsconfig.json`. */
function project(name: string, kind: Kind, files: Readonly<Record<string, string>> = {}, config: object = { imports: IMPORTS }): string {
  const directory = path.join(scratch, 'projects', name);
  const { service, imports, injections } = KINDS[kind];
  const all = {
    'deno.json': JSON.stringify(config),
    'src/report.ts': service,
    'src/container.ts': containerOf(imports, injections),
    'src/main.ts': "import { container } from './container.ts';\nimport { Report } from './report.ts';\nconsole.log(container.resolve(Report).run());\n",
    'build.ts': BUILD,
    ...files,
  };
  for (const [file, text] of Object.entries(all)) {
    mkdirSync(path.dirname(path.join(directory, file)), { recursive: true });
    writeFileSync(path.join(directory, file), text);
  }
  return directory;
}

/** The service is injected in the direct run and in the bundle, and the check passes on Deno and on Node. */
async function injectedEverywhere(directory: string, kind: Kind): Promise<void> {
  const ran = await direct(directory);
  expect(ran.stdout, `direct run\n${said(ran)}`).toContain(KINDS[kind].prints);
  const built = await build(directory);
  expect(built.status, `esbuild build\n${said(built)}`).toBe(0);
  const started = await bundled(directory);
  expect(started.stdout, `bundle\n${said(started)}`).toContain(KINDS[kind].prints);
  for (const [way, check] of [['check on Deno', checkOnDeno], ['check on Node', checkOnNode]] as const) {
    const checked = await check(directory);
    expect(checked.status, `${way}\n${said(checked)}`).toBe(0);
    expect(checked.stdout, way).toContain('1 container(s)');
  }
}

/** A container that extends the partial of `src/part.ts`: only that file imports the JSR classes `Report` takes. */
function partialProject(name: string, specifiers: Readonly<Record<string, string>>): string {
  const classes = Object.keys(specifiers);
  const imports = Object.entries(specifiers).map(([symbol, from]) => `import { ${symbol} } from '${from}';`).join('\n');
  const parameters = classes.map((symbol) => `readonly the${symbol}: ${symbol}`).join(', ');
  const seen = classes.map((symbol) => `this.the${symbol}.constructor.name + ' ' + (this.the${symbol} instanceof ${symbol})`).join(" + ' ' + ");
  return project(name, 'own', {
    'src/report.ts': `${imports}\nexport class Report {\n  constructor(${parameters}) {}\n  run(): string { return 'part ' + ${seen}; }\n}\n`,
    'src/part.ts': `import { definePartialConfig } from '@djodjonx/neosyringe';\n${imports}\nexport const part = definePartialConfig({ injections: [${classes.map((symbol) => `{ token: ${symbol} }`).join(', ')}] });\n`,
    'src/container.ts': `import { defineBuilderConfig } from '@djodjonx/neosyringe';
import { part } from './part.ts';
import { Report } from './report.ts';
export const container = defineBuilderConfig({ name: 'App', extends: [part], injections: [{ token: Report }] });
`,
  });
}

/** The direct run and the bundle of esbuild both print `prints`. */
async function printedByBoth(directory: string, prints: string): Promise<void> {
  const ran = await direct(directory);
  expect(ran.stdout, `direct run\n${said(ran)}`).toContain(prints);
  const built = await build(directory);
  expect(built.status, `esbuild build\n${said(built)}`).toBe(0);
  const started = await bundled(directory);
  expect(started.stdout, `bundle\n${said(started)}`).toContain(prints);
}

/** The direct run, the build and the check all stop with what NeoSyringe says of the import of `src/container.ts`. */
async function refusedEverywhere(directory: string, parts: readonly string[]): Promise<void> {
  for (const [way, stop] of [['direct run', direct], ['esbuild build', build], ['check on Deno', checkOnDeno], ['check on Node', checkOnNode]] as const) {
    const ran = await stop(directory);
    expect(ran.status, `${way}\n${said(ran)}`).not.toBe(0);
    for (const part of parts) expect(`${ran.stdout}\n${ran.stderr}`, way).toContain(part);
  }
}

/** A container that registers `Gone`, imported from `specifier`. */
function refusedProject(name: string, specifier: string): string {
  return project(name, 'own', { 'src/container.ts': containerOf(`import { Gone } from '${specifier}';\n${KINDS.own.imports}`, `{ token: Gone }, ${KINDS.own.injections}`) });
}

/** What `neosyringe-check` on Node says with no `deno` in the `PATH`. */
it('no deno command', async () => {
  const directory = project('no-command', 'own');

  const checked = await checkOnNode(directory, path.join(scratch, 'empty'));

  expect(checked.status, said(checked)).not.toBe(0);
  expect(`${checked.stdout}\n${checked.stderr}`).toContain('no `deno` command is in the PATH');
}, TIMEOUT);

if (runtime.name === 'deno' && !atLeast('2.8.3')) {
  it('old Deno', async () => {
    const directory = await installed(project('old', 'own'));

    for (const [way, stop] of [['esbuild build', build], ['check on Deno', checkOnDeno], ['check on Node', checkOnNode]] as const) {
      const ran = await stop(directory);
      expect(ran.status, `${way}\n${said(ran)}`).not.toBe(0);
      expect(`${ran.stdout}\n${ran.stderr}`, way).toContain(`needs Deno 2.8.3 or newer, found Deno ${runtime.version}`);
    }
  }, TIMEOUT);
}

if (runtime.name === 'deno' && atLeast('2.8.3')) {
  describe(`a project of a deno.json on Deno ${runtime.version}`, () => {
    it('own classes', async () => {
      await injectedEverywhere(await installed(project('own', 'own')), 'own');
    }, TIMEOUT);

    it('jsr classes', async () => {
      await injectedEverywhere(await installed(project('jsr', 'jsr')), 'jsr');
    }, TIMEOUT);

    it('partial registers a jsr class', async () => {
      const directory = await installed(partialProject('partial', { TextLineStream: 'jsr:@std/streams@^1.0.0' }));

      await printedByBoth(directory, 'part TextLineStream true');
    }, TIMEOUT);

    it('partial registers two files of one package', async () => {
      const specifiers = { JsonParseStream: 'jsr:@std/json@^1.0.0', ConcatenatedJsonParseStream: 'jsr:@std/json@^1.0.0' };
      const directory = await installed(partialProject('partial-two', specifiers));

      await printedByBoth(directory, 'part JsonParseStream true ConcatenatedJsonParseStream true');
    }, TIMEOUT);

    it('npm classes', async () => {
      const directory = await installed(project('npm', 'npm'));

      await injectedEverywhere(directory, 'npm');

      expect(existsSync(path.join(directory, 'node_modules'))).toBe(false);
    }, TIMEOUT);

    it('nodeModulesDir auto', async () => {
      for (const kind of ['npm', 'jsr'] as const) {
        const directory = await installed(project(`auto-${kind}`, kind, {}, { nodeModulesDir: 'auto', imports: IMPORTS }));

        await injectedEverywhere(directory, kind);

        expect(existsSync(path.join(directory, 'node_modules/.deno'))).toBe(true);
      }
    }, TIMEOUT);

    it('missing import', async () => {
      const directory = await installed(refusedProject('missing', 'gone-pkg'));

      await refusedEverywhere(directory, ['NEO_TOKEN_UNSUPPORTED: unresolved-import "gone-pkg" at src/container.ts:2:22', 'Import "gone-pkg" not a dependency']);
    }, TIMEOUT);

    it('unknown jsr', async () => {
      const directory = await installed(refusedProject('unknown', 'jsr:@std/nope-xyz'));

      await refusedEverywhere(directory, ['NEO_TOKEN_UNSUPPORTED: unresolved-import "jsr:@std/nope-xyz" at src/container.ts:2:22', 'JSR package not found: @std/nope-xyz']);
    }, TIMEOUT);

    it('no run permission', async () => {
      const directory = await installed(project('no-permission', 'own'));

      const ran = await direct(directory, []);

      expect(ran.status, said(ran)).not.toBe(0);
      expect(ran.stderr).toContain('--allow-run=deno');
      expect(ran.stderr).toContain(suiteBinary);
    }, TIMEOUT);

    it('other PATH deno', async () => {
      const directory = await installed(project('other-path', 'own'));
      const other = path.join(scratch, 'other');
      mkdirSync(other, { recursive: true });
      writeFileSync(path.join(other, 'deno'), '#!/bin/sh\nexit 0\n');
      chmodSync(path.join(other, 'deno'), 0o755);

      const ran = await direct(directory, ['--allow-run=deno'], `${other}${path.delimiter}${process.env.PATH ?? ''}`);

      expect(ran.status, said(ran)).not.toBe(0);
      expect(ran.stderr).toContain(`--allow-run=${suiteBinary}`);
    }, TIMEOUT);

    it('import map edit', async () => {
      const map = (pick: string): string => JSON.stringify({ imports: { ...IMPORTS, pick } });
      const directory = await installed(project('import-map', 'npm', {
        'src/container.ts': containerOf(
          `import { Command as Picked } from 'pick';\n${KINDS.npm.imports}`,
          `{ token: Picked, provider: () => new Picked('one'), dependencies: [] }, ${KINDS.npm.injections.replace(/\{ token: Command,[^}]*\}, /, '')}`,
        ),
        'imports.json': map('./src/nope.ts'),
        'rebuild.ts': `import * as esbuild from 'esbuild';
import { neoSyringePlugin } from '@djodjonx/neosyringe-plugin';

const context = await esbuild.context({ entryPoints: ['src/main.ts'], ${OPTIONS}, plugins: [neoSyringePlugin.esbuild()] });
const rebuild = async () => {
  try {
    await context.rebuild();
    console.log('built');
  } catch (error) {
    console.log('refused ' + error.message);
  }
};
await rebuild();
Deno.writeTextFileSync('imports.json', ${JSON.stringify(map('npm:commander@12.1.0'))});
await rebuild();
await context.dispose();
`,
      }, { importMap: './imports.json' }));

      const ran = await build(directory, 'rebuild.ts');

      expect(ran.stdout, said(ran)).toContain('unresolved-import "pick"');
      expect(ran.stdout.trim().split('\n').at(-1), said(ran)).toBe('built');
    }, TIMEOUT);

    it('watched files', async () => {
      const directory = await installed(project('watched', 'jsr', {
        'watch.ts': `import * as esbuild from 'esbuild';
import { neoSyringePlugin } from '@djodjonx/neosyringe-plugin';

const watched = new Set();
const real = neoSyringePlugin.esbuild();
const recorder = {
  name: 'recorder',
  setup(build) {
    real.setup({ ...build, initialOptions: build.initialOptions, esbuild: build.esbuild, resolve: build.resolve.bind(build),
      onStart: build.onStart.bind(build), onEnd: build.onEnd.bind(build), onResolve: build.onResolve.bind(build), onDispose: build.onDispose.bind(build),
      onLoad(options, callback) {
        build.onLoad(options, async (args) => {
          const result = await callback(args);
          for (const file of result?.watchFiles ?? []) watched.add(file);
          return result;
        });
      },
    });
  },
};
await esbuild.build({ entryPoints: ['src/main.ts'], ${OPTIONS}, plugins: [recorder] });
console.log(JSON.stringify([...watched]));
`,
      }));

      const ran = await build(directory, 'watch.ts');

      expect(ran.status, said(ran)).toBe(0);
      const watched = JSON.parse(ran.stdout.trim().split('\n').at(-1) ?? '[]') as string[];
      expect(watched).toEqual(expect.arrayContaining([path.join(directory, 'deno.json'), path.join(directory, 'deno.lock'), path.join(directory, 'src/report.ts')]));
      expect(watched.filter((file) => file.includes('node_modules'))).toEqual([]);
    }, TIMEOUT);
  });
}
