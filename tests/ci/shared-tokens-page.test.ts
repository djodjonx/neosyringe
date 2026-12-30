import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  BUILD_TIMEOUT, commandsOf, includeFile, includesOf, linkedToolchains, makeWorkspace, namedFilesOf, NATIVE, placeTypescript, removeWorkspaces, root, run, shownText,
} from './helpers/setup-workspace';

// docs/guide/monorepos.md gives the path to publish and use a token package. This test follows it: the files and the commands
// are those the page and the setup pages it links show. From empty folders it builds the package with the packed product,
// packs it, installs the archive in an application, then builds and runs that application.

const PAGE = 'docs/guide/monorepos.md';
const PACKAGE = 'examples/setup/shared-tokens';
const PUBLISH = 'Publish a token package';
const REFUSED = 'What a built package cannot share';
const ARCHIVE = 'acme-tokens-1.0.0.tgz';
const TIMEOUT = 20 * BUILD_TIMEOUT;

type Toolchain = 'tsc' | 'esbuild' | 'vite';

const page = (): string => readFileSync(path.join(root, PAGE), 'utf8');

const setupPage = (name: Toolchain): string => readFileSync(path.join(root, `docs/guide/setup/${name}.md`), 'utf8');

/** The text between the H2 `## <name>` and the next H2, '' when the heading is missing. */
function sectionOf(markdown: string, name: string): string {
  const lines = markdown.split('\n');
  const start = lines.findIndex((line) => line === `## ${name}`);
  if (start === -1) return '';
  const length = lines.slice(start + 1).findIndex((line) => line.startsWith('## '));
  return lines.slice(start + 1, length === -1 ? undefined : start + 1 + length).join('\n');
}

/** The row of the table of what a built package cannot share that names `what`. */
function refusedRow(what: string): string {
  return sectionOf(page(), REFUSED).split('\n').find((line) => line.startsWith('|') && line.includes(what)) ?? '';
}

/** The page says what to do instead of a refused share. */
function expectRemedy(): void {
  expect(sectionOf(page(), REFUSED), 'the page says what to do instead').toMatch(/register them in the application/);
}

/** The files of the package that the section includes, by their path in the package, as includes. */
function packageFiles(): Record<string, string> {
  const shown = includesOf(sectionOf(page(), PUBLISH)).filter((target) => target.includes(`/${PACKAGE}/`) && !target.includes('/app/'));
  return Object.fromEntries(shown.map((target) => [target.split(`${PACKAGE}/`)[1] ?? '', target]));
}

/** The commands of a list that the TypeScript of the job runs: of `build` and `build:ts7`, one. */
function commandsOfJob(markdown: string): string[] {
  const commands = commandsOf(markdown).map((command) => command.replace(/\s+#.*$/, ''));
  if (!commands.includes('npm run build:ts7')) return commands;
  return commands.filter((command) => command !== (NATIVE ? 'npm run build' : 'npm run build:ts7'));
}

function runCommand(command: string, cwd: string): { stdout: string; stderr: string; status: number | null } {
  const [tool = '', ...args] = command.split(/\s+/);
  return run(tool, args, cwd, { TSP_CACHE_DIR: path.join(cwd, '.tsp-cache'), npm_config_offline: 'true', npm_config_audit: 'false', npm_config_fund: 'false' });
}

function ran(command: string, cwd: string): string {
  const result = runCommand(command, cwd);
  expect(result.status, `${cwd}: ${command}\n${result.stdout}\n${result.stderr}`).toBe(0);
  return result.stdout;
}

function write(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

let ws = '';

afterAll(removeWorkspaces);

function workspace(): string {
  if (ws === '') ws = makeWorkspace();
  return ws;
}

/** The `tsc` project needs its own `typescript`, which its `prepare` patches: what its install puts in `node_modules`. */
function installTypescript(project: string): void {
  if (!NATIVE) placeTypescript(project, linkedToolchains().typescript ?? '');
}

/** The package of the page in the empty folder `<name>/tokens`, with `added` at the end of its source. */
function packageProject(name: string, added: readonly string[] = []): string {
  const files = packageFiles();
  expect(Object.keys(files).sort(), 'the section includes the files of the package').toEqual(['package.json', 'src/index.ts', 'tsconfig.json']);
  const project = path.join(workspace(), 'pages', name, 'tokens');
  for (const [file, target] of Object.entries(files)) write(path.join(project, file), shownText(target));
  // The section takes `prepare.mjs` from the tsc setup page.
  const prepare = includesOf(setupPage('tsc')).find((target) => target.endsWith('/prepare.mjs')) ?? '';
  copyFileSync(includeFile(prepare, root), path.join(project, 'prepare.mjs'));
  if (added.length > 0) {
    const source = path.join(project, 'src/index.ts');
    write(source, `import { defineBuilderConfig, definePartialConfig } from '@djodjonx/neosyringe';\n${readFileSync(source, 'utf8')}\n${added.join('\n')}\n`);
  }
  installTypescript(project);
  return project;
}

/** The commands of the section for the package folder, in their order: all but the install of the application. */
function packageCommands(): string[] {
  return commandsOfJob(sectionOf(page(), PUBLISH)).filter((command) => !command.startsWith('npm install'));
}

/** Builds and packs the package, and returns the archive. */
function pack(project: string): string {
  const commands = packageCommands();
  expect(commands, 'the section packs the package').toContain('npm pack');
  for (const command of commands) ran(command, project);
  return path.join(project, ARCHIVE);
}

const packed = new Map<string, string>();

/** The archive of the package with `added`, built once. */
function archiveOf(name: string, added: readonly string[] = []): string {
  let archive = packed.get(name);
  if (archive === undefined) {
    archive = pack(packageProject(name, added));
    packed.set(name, archive);
  }
  return archive;
}

/**
 * The application `<name>/app`: the archive installed by the command of the section, the files the setup page of `toolchain`
 * includes, and `main` as `src/main.ts`.
 */
function application(name: string, archive: string, toolchain: Toolchain, main: string): string {
  const folder = path.join(workspace(), 'pages', name);
  const app = path.join(folder, 'app');
  mkdirSync(path.join(folder, 'tokens'), { recursive: true });
  if (path.join(folder, 'tokens', ARCHIVE) !== archive) copyFileSync(archive, path.join(folder, 'tokens', ARCHIVE));

  // The install of the section, offline: the runtime the package depends on is the packed one.
  const runtime = readdirSync(path.join(workspace(), 'archives')).find((file) => file.startsWith('djodjonx-neosyringe-0')) ?? '';
  write(path.join(app, 'package.json'), JSON.stringify({ private: true, overrides: { '@djodjonx/neosyringe': `file:${path.join(workspace(), 'archives', runtime)}` } }));
  const installs = commandsOfJob(sectionOf(page(), PUBLISH)).filter((command) => command.startsWith('npm install'));
  expect(installs, 'the section installs the archive').toEqual([`npm install ../tokens/${ARCHIVE}`]);
  ran(installs[0] ?? '', app);

  for (const target of includesOf(setupPage(toolchain))) {
    const file = includeFile(target, root);
    const shown = path.relative(path.join(root, 'examples/setup'), file).split(path.sep);
    if (shown[0] === toolchain) cpSync(file, path.join(app, ...shown.slice(1)));
  }
  write(path.join(app, 'src/main.ts'), main);
  if (toolchain === 'tsc') installTypescript(app);
  return app;
}

/** The commands of the setup page, the install ones left out: `npm run prepare` for tsc, the build, `npm start`. */
function applicationCommands(toolchain: Toolchain): string[] {
  return commandsOfJob(setupPage(toolchain));
}

/** The `app/main.ts` that the section includes under `src/main.ts`. */
function mainOfPage(): string {
  const main = namedFilesOf(sectionOf(page(), PUBLISH))['src/main.ts'];
  expect(main, 'the section shows src/main.ts').toBeDefined();
  return main ?? '';
}

/** The line the section says the application prints. */
function lineOfPage(): string {
  const line = /prints `(\[LOG\] [^`]+)`/.exec(sectionOf(page(), PUBLISH))?.[1];
  expect(line, 'the section says what the application prints').toBeDefined();
  return line ?? '';
}

/** Runs the commands of the setup page, expects the line of the section and returns what the last one printed. */
function buildsAndPrints(toolchain: Toolchain, app: string): string {
  const outputs = applicationCommands(toolchain).map((command) => ran(command, app));
  const printed = outputs.at(-1) ?? '';
  expect(printed, `${toolchain}: the last command prints the line of the shared token`).toContain(lineOfPage());
  return printed;
}

/** The application of the page with the toolchain of one setup page. */
function followsPage(name: string, toolchain: Toolchain): { app: string } {
  const section = sectionOf(page(), PUBLISH);
  expect(section, `the section links the ${toolchain} setup page`).toContain(`](/guide/setup/${toolchain})`);
  const main = mainOfPage();
  return { app: application(name, archiveOf('publish'), toolchain, main) };
}

/**
 * The application of the page registers a class of the package whose constructor takes a dependency of the package: the
 * example shows both, the page says what the constructor needs, and the application prints what only that class sends.
 */
function classWithDependency(toolchain: Toolchain): void {
  expect(mainOfPage(), 'the application registers a class of the package').toContain('{ token: useInterface<Mailer>(), provider: LogMailer }');
  expect(shownText(`@/../${PACKAGE}/src/index.ts`), 'the constructor of the class takes an interface').toContain('constructor(private readonly logger: Logger)');
  expect(sectionOf(page(), PUBLISH), 'the page says what a constructor parameter needs').toMatch(/each constructor parameter needs a published interface type/i);
  const { app } = followsPage(`app-class-${toolchain}`, toolchain);
  expect(buildsAndPrints(toolchain, app), `${toolchain}: the class of the package got its dependency`).toContain('[LOG] shared mail');
}

/**
 * The package with `declared`, an exported object that holds an inline `useInterface`: the manifest step stops the build,
 * as the page says, and the page says that with a token const the package builds.
 */
function stopsThePackageBuild(name: string, declared: string): void {
  const said = sectionOf(page(), REFUSED);
  expect(said, 'the page says an inline useInterface stops the package build').toContain('`tokens held inside an exported object are not supported: <name>`');
  expect(said).toMatch(/inline `useInterface<T>\(\)`/);
  expect(said, 'the page says the package builds with a token const').toMatch(/With a token const, the package builds/);
  const project = packageProject(name, [declared]);
  const commands = packageCommands();
  const build = commands.findIndex((command) => command.startsWith('npm run build'));
  expect(build, 'the section builds the package').toBeGreaterThanOrEqual(0);
  for (const command of commands.slice(0, build)) ran(command, project);
  const built = runCommand(commands[build] ?? '', project);
  const output = `${built.stdout}\n${built.stderr}`;
  expect(built.status, output).not.toBe(0);
  expect(output).toContain('tokens held inside an exported object are not supported: shared');
  expect(existsSync(path.join(project, 'tokens.json')), 'no manifest is written').toBe(false);
}

/** The JavaScript a Vite build wrote. */
function assetsOf(app: string): string {
  const assets = path.join(app, 'dist/assets');
  return readdirSync(assets).filter((file) => file.endsWith('.js')).map((file) => readFileSync(path.join(assets, file), 'utf8')).join('\n');
}

describe('the token package of the Monorepos page', () => {
  it('app of the page, tsc', () => {
    const { app } = followsPage('app-tsc', 'tsc');
    buildsAndPrints('tsc', app);
  }, TIMEOUT);

  it('app of the page, esbuild', () => {
    const { app } = followsPage('app-esbuild', 'esbuild');
    buildsAndPrints('esbuild', app);
  }, TIMEOUT);

  it('app of the page, Vite bundled', () => {
    const { app } = followsPage('app-vite', 'vite');
    buildsAndPrints('vite', app);
    expect(assetsOf(app), 'the package is in the bundle').not.toMatch(/from\s*["']@acme\/tokens["']/);
  }, TIMEOUT);

  it('app of the page, Vite external', () => {
    const { app } = followsPage('app-vite-external', 'vite');
    const file = path.join(app, 'vite.config.ts');
    const config = readFileSync(file, 'utf8');
    const external = config.replace('plugins: [neoSyringePlugin.vite()]', "plugins: [neoSyringePlugin.vite()],\n  build: { rollupOptions: { external: ['@acme/tokens'] } }");
    expect(external, 'the config of the Vite page takes the option').not.toBe(config);
    writeFileSync(file, external);
    buildsAndPrints('vite', app);
    expect(assetsOf(app), 'the package is left external').toMatch(/from\s*["']@acme\/tokens["']/);
  }, TIMEOUT);

  it('app file of the page resolves with the imported token', () => {
    const include = `@/../${PACKAGE}/app/main.ts`;
    expect(includesOf(sectionOf(page(), PUBLISH)), 'the section includes the application file').toContain(include);
    const main = shownText(include);
    expect(main).toContain('{ token: useInterface<Logger>(), provider: ConsoleLogger }');
    expect(main).toContain('container.resolve(LoggerToken)');
    expect(main).toMatch(/import \{[^}]*\bLoggerToken\b[^}]*\} from '@acme\/tokens';/);
    expect(existsSync(path.join(root, PACKAGE, 'app/package.json')), 'no package.json beside the application file').toBe(false);
    const shown = [page(), ...includesOf(page()).map((target) => shownText(target))].join('\n');
    expect(shown, 'the page registers no token const').not.toMatch(/\btoken: LoggerToken\b/);

    // The application reads the token of the package: with another key in the installed package, it finds no service.
    const { app } = followsPage('app-token', 'esbuild');
    const installed = path.join(app, 'node_modules/@acme/tokens/dist/index.js');
    const built = readFileSync(installed, 'utf8');
    const wrong = built.replace(/LoggerToken = "[^"]+"/, 'LoggerToken = "WRONG"');
    expect(wrong, 'the installed package holds the key of its token').not.toBe(built);
    writeFileSync(installed, wrong);
    ran('npm run build', app);
    const started = runCommand('npm start', app);
    expect(started.status, started.stdout).not.toBe(0);
    expect(started.stderr).toContain('WRONG');
  }, TIMEOUT);

  it('class with a dependency of the package, tsc', () => {
    classWithDependency('tsc');
  }, TIMEOUT);

  it('class with a dependency of the package, Vite', () => {
    classWithDependency('vite');
  }, TIMEOUT);

  it('exported partial with an inline useInterface stops the package build', () => {
    stopsThePackageBuild('inline-partial', 'export const shared = definePartialConfig({ injections: [{ token: useInterface<Logger>(), provider: ConsoleLogger }] });');
  }, TIMEOUT);

  it('exported container with an inline useInterface stops the package build', () => {
    stopsThePackageBuild('inline-container', 'export const shared = defineBuilderConfig({ injections: [{ token: useInterface<Logger>(), provider: ConsoleLogger }] });');
  }, TIMEOUT);

  it('shared partial refused', () => {
    expect(refusedRow('partial'), 'the page says a partial is refused').toContain('NEO_CONFIG_UNSUPPORTED');
    expectRemedy();
    const archive = archiveOf('partial', ['export const shared = definePartialConfig({ injections: [{ token: LoggerToken, provider: ConsoleLogger }] });']);
    const app = application('partial-app', archive, 'esbuild', [
      "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
      "import { shared } from '@acme/tokens';",
      'export const container = defineBuilderConfig({ extends: [shared], injections: [] });',
      '',
    ].join('\n'));
    const built = runCommand('npm run build', app);
    const output = `${built.stdout}\n${built.stderr}`;
    expect(built.status, output).not.toBe(0);
    expect(output).toContain('NEO_CONFIG_UNSUPPORTED');
    expect(output, 'the manifest of the package is read').not.toContain('NEO_TOKEN_BOUNDARY_UNSUPPORTED');
  }, TIMEOUT);

  it('shared container refused', () => {
    expect(refusedRow('container'), 'the page says a container is refused').toContain('NEO_MISSING_PROVIDER');
    expectRemedy();
    const archive = archiveOf('container', ['export const shared = defineBuilderConfig({ injections: [{ token: LoggerToken, provider: ConsoleLogger }] });']);
    const main = (own: readonly string[]): string => [
      "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';",
      "import { ConsoleLogger, shared, type Logger } from '@acme/tokens';",
      "class Svc { constructor(private readonly logger: Logger) {} run(): void { this.logger.log('shared container'); } }",
      `export const container = defineBuilderConfig({ useContainer: shared, injections: [${[...own, '{ token: Svc }'].join(', ')}] });`,
      'container.resolve(Svc).run();',
      '',
    ].join('\n');
    const app = application('container-app', archive, 'esbuild', main([]));
    const built = runCommand('npm run build', app);
    const output = `${built.stdout}\n${built.stderr}`;
    expect(built.status, output).not.toBe(0);
    expect(output).toContain('NEO_MISSING_PROVIDER');

    // The control: the same application passes once it registers Logger itself.
    write(path.join(app, 'src/main.ts'), main(['{ token: useInterface<Logger>(), provider: ConsoleLogger }']));
    ran('npm run build', app);
    expect(ran('npm start', app)).toContain('[LOG] shared container');
  }, TIMEOUT);

  it('object of tokens gets no manifest', () => {
    const row = refusedRow('object of tokens');
    expect(row, 'the page says an object of tokens gets no manifest').toContain('no manifest');
    expect(row).toContain('`TOKENS`');
    expectRemedy();
    const project = packageProject('object', ['export const TOKENS = { Logger: useInterface<Logger>() };']);
    const commands = packageCommands();
    const build = commands.findIndex((command) => command.startsWith('npm run build'));
    expect(build, 'the section builds the package').toBeGreaterThanOrEqual(0);
    for (const command of commands.slice(0, build)) ran(command, project);
    const built = runCommand(commands[build] ?? '', project);
    const output = `${built.stdout}\n${built.stderr}`;
    expect(built.status, output).not.toBe(0);
    expect(output).toContain('TOKENS');
    expect(existsSync(path.join(project, 'dist/index.js')), 'the package compiled: the manifest step failed').toBe(true);
    expect(existsSync(path.join(project, 'tokens.json')), 'no manifest is written').toBe(false);
  }, TIMEOUT);
});
