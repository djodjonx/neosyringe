import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { buildViteAt, buildWithRspack, buildWithVite, buildWithWebpack, errorText, type BundlerBuild } from './helpers/bundler-builds';
import { runBundle } from './helpers/t21-bundle';

const ALIAS_DI = "export { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';\n";
const ALIAS_TYPES = 'export class Db { q() { return 1; } }\n';
const ALIAS_CONTAINER = `
import { defineBuilderConfig } from '@/di';
import { Db } from './types';
export const container = defineBuilderConfig({ name: 'A', injections: [{ token: Db }] });
export function run() {
  return container.resolve(Db).q();
}
`;

function aliasProject(): Record<string, string> {
  return {
    'src/di.ts': ALIAS_DI,
    'src/types.ts': ALIAS_TYPES,
    'src/container.ts': ALIAS_CONTAINER,
  };
}

// Real production builds of tests/e2e/fixtures/t21-closed. One build per fixture
// per bundler, shared by the asserts below. Needs a fresh `pnpm build`.

const fixtureDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'fixtures/t21-closed');
const SENTINEL = 'T21_SENTINEL_UNREACHABLE';
const EFFECT = 'T21_EFFECT_REQUIRED';
const CLOSED_OPTION = "optimization: { mode: 'closed', roots: [pipeline], eager: [worker] },";

const MISSING_PROVIDER = `
import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';

interface IFromA { id: number }

export const c = defineBuilderConfig({
  injections: [],
});

export function run() {
  return c.resolve(useInterface<IFromA>());
}
`;

function fixture(name: string): string {
  return readFileSync(path.join(fixtureDir, name), 'utf8');
}

function namesOf(value: unknown): unknown {
  if (value !== null && typeof value === 'object' && 'names' in value) return value.names;
  return undefined;
}

describe('T22 real bundlers', () => {
  let viteOpen: BundlerBuild;
  let viteClosed: BundlerBuild;
  let webpackOpen: BundlerBuild;
  let webpackClosed: BundlerBuild;
  let viteMissing: unknown;
  let webpackMissing: unknown;

  beforeAll(async () => {
    const app = fixture('app.ts');
    expect(app).toContain(CLOSED_OPTION);
    const heavy = fixture('heavy.ts');
    const openFiles = { 'app.ts': app.replace(CLOSED_OPTION, ''), 'heavy.ts': heavy };
    const closedFiles = { 'app.ts': app, 'heavy.ts': heavy };
    const missingFiles = { 'app.ts': MISSING_PROVIDER };

    viteOpen = await buildWithVite(openFiles);
    viteClosed = await buildWithVite(closedFiles);
    try {
      viteMissing = await buildWithVite(missingFiles);
    } catch (error) {
      viteMissing = error;
    }
    webpackOpen = await buildWithWebpack(openFiles);
    webpackClosed = await buildWithWebpack(closedFiles);
    try {
      webpackMissing = await buildWithWebpack(missingFiles);
    } catch (error) {
      webpackMissing = error;
    }
  }, 60_000); // Six real bundler builds, including cold Windows module loading.

  it('T22 vite open bundle returns names and keeps the sentinel', async () => {
    expect(namesOf(await runBundle(viteOpen.code))).toEqual(['auth', 'log']);
    expect(viteOpen.code).toContain(SENTINEL);
  });

  it('T22 webpack open bundle returns names and keeps the sentinel', async () => {
    expect(namesOf(await runBundle(webpackOpen.code))).toEqual(['auth', 'log']);
    expect(webpackOpen.code).toContain(SENTINEL);
  });

  it('T22 vite closed bundle drops the sentinel and runs the effect', async () => {
    expect(viteClosed.code).not.toContain(SENTINEL);
    expect(viteClosed.code).toContain(EFFECT);
    expect(await runBundle(viteClosed.code)).toEqual({
      names: ['auth', 'log'],
      workerStarts: 1,
      effects: [EFFECT],
    });
  });

  it('T22 webpack closed bundle drops the sentinel and runs the effect', async () => {
    expect(webpackClosed.code).not.toContain(SENTINEL);
    expect(webpackClosed.code).toContain(EFFECT);
    expect(await runBundle(webpackClosed.code)).toEqual({
      names: ['auth', 'log'],
      workerStarts: 1,
      effects: [EFFECT],
    });
  });

  it('T22 vite build rejects NEO_MISSING_PROVIDER', () => {
    expect(viteMissing).toBeInstanceOf(Error);
    const text = errorText(viteMissing);
    expect(text).toContain('NEO_MISSING_PROVIDER');
    expect(text).toContain('IFromA');
  });

  it('T22 webpack compile fails with NEO_MISSING_PROVIDER', () => {
    expect(webpackMissing).toBeInstanceOf(Error);
    const text = errorText(webpackMissing);
    expect(text).toContain('NEO_MISSING_PROVIDER');
    expect(text).toContain('IFromA');
  });
});

// Separate suite so a name filter does not run the Vite and webpack builds.
describe('T22 rspack real bundler', () => {
  let rspackOpen: BundlerBuild;
  let rspackClosed: BundlerBuild;
  let rspackMissing: unknown;

  beforeAll(async () => {
    const app = fixture('app.ts');
    expect(app).toContain(CLOSED_OPTION);
    const heavy = fixture('heavy.ts');
    const openFiles = { 'app.ts': app.replace(CLOSED_OPTION, ''), 'heavy.ts': heavy };
    const closedFiles = { 'app.ts': app, 'heavy.ts': heavy };
    const missingFiles = { 'app.ts': MISSING_PROVIDER };

    rspackOpen = await buildWithRspack(openFiles);
    rspackClosed = await buildWithRspack(closedFiles);
    try {
      rspackMissing = await buildWithRspack(missingFiles);
    } catch (error) {
      rspackMissing = error;
    }
  });

  it('T22 rspack open bundle returns names and keeps the sentinel', async () => {
    expect(namesOf(await runBundle(rspackOpen.code))).toEqual(['auth', 'log']);
    expect(rspackOpen.code).toContain(SENTINEL);
  });

  it('T22 rspack closed bundle drops the sentinel and runs the effect', async () => {
    expect(rspackClosed.code).not.toContain(SENTINEL);
    expect(rspackClosed.code).toContain(EFFECT);
    expect(await runBundle(rspackClosed.code)).toEqual({
      names: ['auth', 'log'],
      workerStarts: 1,
      effects: [EFFECT],
    });
  });

  it('T22 rspack compile fails with NEO_MISSING_PROVIDER', () => {
    expect(rspackMissing).toBeInstanceOf(Error);
    const text = errorText(rspackMissing);
    expect(text).toContain('NEO_MISSING_PROVIDER');
    expect(text).toContain('IFromA');
  });
});

const MULTI_ONLY_PARAMETER = `
import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';

interface IPlugin { name: string }
class P1 implements IPlugin { name = 'p1'; }
class One { constructor(public p: IPlugin) {} }

export const c = defineBuilderConfig({
  injections: [
    { token: useInterface<IPlugin>(), provider: P1, multi: true },
    { token: One },
  ],
});

export const run = () => String(c.resolve(One).p);
`;

describe('T22 multi-only constructor parameter', () => {
  it('T22 vite build rejects NEO_MULTI_REQUIRES_RESOLVE_ALL for a multi-only constructor parameter', async () => {
    let caught: unknown;
    try {
      await buildWithVite({ 'app.ts': MULTI_ONLY_PARAMETER });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(Error);
    const text = errorText(caught);
    expect(text).toContain('NEO_MULTI_REQUIRES_RESOLVE_ALL');
    expect(text).toContain("'One'");
    expect(text).toContain("'p'");
    expect(text).toContain("'IPlugin'");
  }, 60_000);
});

const CONDITIONAL_PROVIDER = `
import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';

interface ILogger { log(): string }
class L1 implements ILogger { log(): string { return 'one'; } }
class L2 implements ILogger { log(): string { return 'two'; } }
declare const prod: boolean;
const token = useInterface<ILogger>();

export const c = defineBuilderConfig({
  name: 'Conditional',
  injections: [{ token: token, provider: prod ? L1 : L2 }],
});

export const run = () => c.resolve(token).log();
`;

describe('T22 unreadable provider', () => {
  it('T22 vite build rejects NEO_CONFIG_UNSUPPORTED for a conditional provider', async () => {
    let caught: unknown;
    try {
      await buildWithVite({ 'app.ts': CONDITIONAL_PROVIDER });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(Error);
    const text = errorText(caught);
    expect(text).toContain('NEO_CONFIG_UNSUPPORTED');
    expect(text).toContain('provider must be a class name or a namespace member; a conditional expression is not read.');
  }, 60_000);
});

describe('T22 bundler alias', () => {
  it('fails a Vite build whose marker import only a bundler alias resolves', async () => {
    let caught: unknown;
    try {
      await buildWithVite(aliasProject(), { alias: { '@': 'src' }, entry: 'src/container.ts' });
    } catch (error) {
      caught = error;
    }
    const text = errorText(caught);
    expect(text).toContain('NEO_CONFIG_UNSUPPORTED');
    expect(text).toContain("'@/di'");
    expect(text).toContain('tsconfig.json');
  });

  it('builds the same project when the alias is in tsconfig paths', async () => {
    const built = await buildWithVite(aliasProject(), {
      alias: { '@': 'src' },
      paths: { '@/*': ['src/*'] },
      entry: 'src/container.ts',
    });
    expect(await runBundle(built.code)).toBe(1);
  });
});

const kept: string[] = [];
afterEach(() => {
  for (const dir of kept.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const TYPES = [
  'export interface ILogger { log(m: string): string }',
  'export class ConsoleLogger implements ILogger { log(m: string) { return m; } }',
  'export class Maybe { constructor(readonly logger: ILogger | undefined) {} }',
  '',
].join('\n');
const CONTAINER = [
  "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';",
  "import { ConsoleLogger, Maybe, type ILogger } from './types';",
  'export const container = defineBuilderConfig({ name: \'A\', injections: [',
  '  { token: useInterface<ILogger>(), provider: ConsoleLogger }, { token: Maybe },',
  '] });',
  '',
].join('\n');

function place(dir: string, name: string, text: string): void {
  const file = path.join(dir, name);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

function options(strict: boolean): string {
  const syringe = path.join(repo, 'packages/neosyringe').replace(/\\/g, '/');
  return JSON.stringify({
    target: 'ES2022',
    module: 'ESNext',
    moduleResolution: 'bundler',
    strict,
    baseUrl: '.',
    paths: { '@djodjonx/neosyringe': [syringe] },
  });
}

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

describe('T22 tsconfig root', () => {
  it('T22 vite builds the same bundle from the package folder and from the monorepo root', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 't22-root-'));
    kept.push(dir);
    place(dir, 'tsconfig.json', `{"compilerOptions":${options(false)},"include":["packages/*/**/*.ts"]}`);
    place(dir, 'packages/app/tsconfig.json', `{"compilerOptions":${options(true)},"include":["*.ts"]}`);
    place(dir, 'packages/app/types.ts', TYPES);
    place(dir, 'packages/app/container.ts', CONTAINER);
    const app = path.join(dir, 'packages/app');
    let fromPackage = '';
    let fromRoot = '';
    try {
      fromPackage = (await buildViteAt({ dir, root: app, cwd: app, entry: 'container.ts' })).code;
      fromRoot = (await buildViteAt({ dir, root: app, cwd: dir, entry: 'container.ts' })).code;
    } finally {
      rmSync(dir, { recursive: true, force: true });
      kept.pop();
    }
    // Vite names each module in a line comment relative to the working directory, so the two
    // bundles differ by that comment and match once those lines are removed.
    const norm = (code: string): string => code.replace(/^\/\/.*$/gm, '');
    expect(fromPackage).toContain('new Maybe(void 0)');
    expect(fromRoot).toContain('new Maybe(void 0)');
    expect(norm(fromRoot)).toBe(norm(fromPackage));
  }, 60_000);

  it('T22 vite builds a create-vite layout with project set to the app tsconfig', async () => {
    const parent = mkdtempSync(path.join(tmpdir(), 't22-create-vite-'));
    kept.push(parent);
    const layout = path.join(parent, 'layout');
    place(layout, 'tsconfig.json', JSON.stringify({
      files: [],
      references: [{ path: './tsconfig.app.json' }, { path: './tsconfig.node.json' }],
    }));
    place(layout, 'tsconfig.app.json', `{"compilerOptions":${options(true)},"include":["src"]}`);
    place(layout, 'tsconfig.node.json', `{"compilerOptions":${options(true)},"include":["vite.config.ts"]}`);
    place(layout, 'vite.config.ts', 'export {};\n');
    place(layout, 'src/types.ts', TYPES);
    place(layout, 'src/container.ts', CONTAINER);
    let code = '';
    let warnings: string[] = [];
    let failed = '';
    try {
      const built = await buildViteAt({
        dir: parent,
        root: layout,
        cwd: parent,
        project: 'tsconfig.app.json',
        entry: 'src/container.ts',
      });
      code = built.code;
      warnings = built.warnings;
    } catch (error) {
      failed = error instanceof Error ? error.message : String(error);
    } finally {
      rmSync(parent, { recursive: true, force: true });
      kept.pop();
    }
    expect(failed).toBe('');
    expect(code).toContain('new Maybe(void 0)');
    expect(warnings.some((warning) => warning.includes('NEO_PROJECT_REFERENCES_UNSUPPORTED'))).toBe(false);
  }, 60_000);
});
