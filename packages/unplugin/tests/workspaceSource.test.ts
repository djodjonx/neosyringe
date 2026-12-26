import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build as viteBuild } from 'vite';
import { afterEach, describe, expect, it } from 'vitest';
import { neoSyringePlugin } from '../src/index';
import { answerOf, bundle, checkOf, monorepo, workspace, type Bundler } from './helpers/check-and-run';
import { outcome } from './helpers/session-harness';

/**
 * A package of a workspace (`workspace:*`) whose `exports` give its TypeScript source, and that publishes no tokens manifest, is
 * local source: the bundler inlines its modules and the plugin transforms them, so its tokens have one identity whichever path a
 * file is read by. A real workspace, real links, real bundlers; the bundle is run. Needs `pnpm build` (core and neosyringe).
 */

const SLOW = 60_000;

afterEach(() => workspace.release());

const CLASSES = `export interface Logger { log(message: string): string }
export class ConsoleLogger implements Logger { log(message: string): string { return 'log:' + message; } }
export class Database { private readonly rows = 'rows'; read(): string { return this.rows; } }
export class Repo { constructor(private readonly db: Database, private readonly logger: Logger) {} all(): string { return this.logger.log(this.db.read()); } }
`;
const REGISTRATIONS = '{ token: useInterface<Logger>(), provider: ConsoleLogger }, { token: Database }, { token: Repo }';
const NEO_DEPENDENCY = { dependencies: { '@djodjonx/neosyringe': '*' } };

const EXTENDS_A_PARTIAL = `import { defineBuilderConfig } from '@djodjonx/neosyringe';
import { Repo, infraPartial } from '@acme/infra';
const container = defineBuilderConfig({ name: 'App', extends: [infraPartial] });
export const answer = container.resolve(Repo).all();
`;

describe('a workspace package read as TypeScript source', { timeout: SLOW }, () => {
  it.each<Bundler>(['esbuild', 'vite'])('a container that extends a partial of the package has its services (%s)', async (bundler) => {
    const app = monorepo({ 'src/main.ts': EXTENDS_A_PARTIAL }, {
      '@acme/infra': {
        manifest: NEO_DEPENDENCY,
        files: {
          'src/index.ts': `import { definePartialConfig, useInterface } from '@djodjonx/neosyringe';\n${CLASSES}export const infraPartial = definePartialConfig({ injections: [${REGISTRATIONS}] });\n`,
        },
      },
    });
    expect({ check: checkOf(app), answer: await answerOf(app, bundler) }).toEqual({ check: [], answer: 'log:rows' });
  });

  it.each<Bundler>(['esbuild', 'vite'])('a class of the application takes a class and an interface of the package (%s)', async (bundler) => {
    const app = monorepo({
      'src/main.ts': `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
import { ConsoleLogger, Database, type Logger } from '@acme/infra';
class Service { constructor(readonly db: Database, readonly logger: Logger) {} }
const container = defineBuilderConfig({ injections: [{ token: Database }, { token: useInterface<Logger>(), provider: ConsoleLogger }, { token: Service }] });
export const answer = container.resolve(Service).logger.log(container.resolve(Service).db.read());
`,
    }, { '@acme/infra': { manifest: NEO_DEPENDENCY, files: { 'src/index.ts': CLASSES } } });
    expect({ check: checkOf(app), answer: await answerOf(app, bundler) }).toEqual({ check: [], answer: 'log:rows' });
  });

  it.each<Bundler>(['esbuild', 'vite'])('a parent container of the package answers for an interface the package declares (%s)', async (bundler) => {
    const app = monorepo({
      'src/main.ts': `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
import { infraContainer, type Logger } from '@acme/infra';
class Service { constructor(readonly logger: Logger) {} }
const container = defineBuilderConfig({ name: 'App', useContainer: infraContainer, injections: [{ token: Service }] });
export const answer = [container.resolve(Service).logger.log('child'), infraContainer.resolve(useInterface<Logger>()).log('parent')];
`,
    }, {
      '@acme/infra': {
        manifest: { devDependencies: { '@djodjonx/neosyringe': '*' } },
        files: {
          'src/index.ts': `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';\n${CLASSES}export const infraContainer = defineBuilderConfig({ name: 'Infra', injections: [${REGISTRATIONS}] });\n`,
        },
      },
    });
    expect({ check: checkOf(app), answer: await answerOf(app, bundler) }).toEqual({ check: [], answer: ['log:child', 'log:parent'] });
  });

  it('a class two linked packages reach by their own links is one token, and one type', async () => {
    const app = monorepo({
      'src/main.ts': `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
import { databaseToken, type Store } from '@acme/domain';
import { infraPartial, Repo, SqlStore } from '@acme/infra';
const container = defineBuilderConfig({ extends: [infraPartial], injections: [{ token: databaseToken, provider: SqlStore }] });
export const answer = [container.resolve(Repo).all(), container.resolve(useInterface<Store>()).name()];
`,
    }, {
      '@acme/domain': {
        manifest: NEO_DEPENDENCY,
        files: {
          'src/index.ts': `import { useInterface } from '@djodjonx/neosyringe';
export abstract class Named { private readonly label = 'sql'; name(): string { return this.label; } }
export interface Store extends Named { read(): string }
export const databaseToken = useInterface<Store>();
`,
        },
      },
      '@acme/infra': {
        manifest: NEO_DEPENDENCY,
        links: ['@acme/domain'],
        files: {
          'src/index.ts': `import { definePartialConfig, useInterface } from '@djodjonx/neosyringe';
import { Named, type Store } from '@acme/domain';
export class SqlStore extends Named implements Store { read(): string { return 'rows'; } }
export class Repo { constructor(private readonly store: Store) {} all(): string { return this.store.read(); } }
export const infraPartial = definePartialConfig({ expects: [useInterface<Store>()], injections: [{ token: Repo }] });
`,
        },
      },
    });
    expect({ check: checkOf(app), answer: await answerOf(app, 'esbuild') }).toEqual({ check: [], answer: ['rows', 'sql'] });
  });

  it('a manifest that lists the published declarations does not refuse the source of the workspace', async () => {
    const app = monorepo({ 'src/main.ts': EXTENDS_A_PARTIAL }, {
      '@acme/infra': {
        manifest: { ...NEO_DEPENDENCY, neosyringe: { tokensManifest: './tokens.json' } },
        files: {
          'tokens.json': JSON.stringify({ schemaVersion: 1, packageName: '@acme/infra', contractVersion: '1', tokens: [] }),
          'src/index.ts': `import { definePartialConfig, useInterface } from '@djodjonx/neosyringe';\n${CLASSES}export const infraPartial = definePartialConfig({ injections: [${REGISTRATIONS}] });\n`,
        },
      },
    });
    expect({ check: checkOf(app), answer: await answerOf(app, 'esbuild') }).toEqual({ check: [], answer: 'log:rows' });
  });

  it.each<Bundler>(['esbuild', 'vite', 'rollup', 'rolldown', 'webpack', 'rspack'])('a class of the package is one class when the bundler keeps the links (%s)', async (bundler) => {
    const app = monorepo({
      'src/part.ts': `import { definePartialConfig } from '@djodjonx/neosyringe';
import { Database } from '@acme/infra';
export const part = definePartialConfig({ injections: [{ token: Database }] });
`,
      'src/main.ts': `import { defineBuilderConfig } from '@djodjonx/neosyringe';
import { Database } from '@acme/infra';
import { part } from './part';
const container = defineBuilderConfig({ extends: [part] });
export const answer = container.resolve(Database).read();
`,
    }, { '@acme/infra': { files: { 'src/index.ts': CLASSES } } });
    expect({ check: checkOf(app, { preserveSymlinks: true }), answer: await answerOf(app, bundler, { keepsLinks: true }) }).toEqual({ check: [], answer: 'rows' });
  });

  it.each<Bundler>(['esbuild', 'vite'])('a container that extends a linked partial answers when the bundler keeps the links (%s)', async (bundler) => {
    const app = monorepo({ 'src/main.ts': EXTENDS_A_PARTIAL }, {
      '@acme/infra': {
        manifest: NEO_DEPENDENCY,
        files: {
          'src/index.ts': `import { definePartialConfig, useInterface } from '@djodjonx/neosyringe';\n${CLASSES}export const infraPartial = definePartialConfig({ injections: [${REGISTRATIONS}] });\n`,
        },
      },
    });
    expect({ check: checkOf(app, { preserveSymlinks: true }), answer: await answerOf(app, bundler, { keepsLinks: true }) }).toEqual({ check: [], answer: 'log:rows' });
  });

  it('the check answers the same when the compiler keeps the links', () => {
    const app = monorepo({ 'src/main.ts': EXTENDS_A_PARTIAL }, {
      '@acme/infra': {
        manifest: NEO_DEPENDENCY,
        files: {
          'src/index.ts': `import { definePartialConfig, useInterface } from '@djodjonx/neosyringe';\n${CLASSES}export const infraPartial = definePartialConfig({ injections: [${REGISTRATIONS}] });\n`,
        },
      },
    });
    expect(checkOf(app, { preserveSymlinks: true })).toEqual([]);
  });
});

/** What `tsc` writes for `CLASSES`, and a consumer that takes `Database` and `Logger` from it by the names `db` and `log`. */
const BUILT: Record<string, string> = {
  'dist/index.d.ts': `export interface Logger { log(message: string): string }
export declare class ConsoleLogger implements Logger { log(message: string): string }
export declare class Database { private readonly rows; read(): string }
`,
  'dist/index.js': "export class ConsoleLogger { log(message) { return 'log:' + message; } }\nexport class Database { rows = 'rows'; read() { return this.rows; } }\n",
};
const BUILT_MANIFEST = { ...NEO_DEPENDENCY, exports: { types: './dist/index.d.ts', default: './dist/index.js' } };

const consumerOf = (declared: string, db: string, log: string): string => `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
import { ConsoleLogger, Database, type Logger } from '@acme/infra';
${declared}class Service { constructor(readonly db: ${db}, readonly logger: ${log}) {} }
const container = defineBuilderConfig({ injections: [{ token: ${db} }, { token: useInterface<${log}>(), provider: ConsoleLogger }, { token: Service }] });
const service = container.resolve(Service);
export const answer = service.logger.log(service.db.read());
`;

describe('a workspace package read as built declarations, with no tokens manifest', { timeout: SLOW }, () => {
  const built = (main: string): string => monorepo({ 'src/main.ts': main }, { '@acme/infra': { manifest: BUILT_MANIFEST, files: BUILT } });
  /** The first line and the message of each block: where, which code and which reason. */
  const headsOf = (text: string): string[] => [...new Set(text.match(/src\/main\.ts:\d+:\d+ error NEO_\w+\nNEO_\w+: [\w-]+ \S+ \w+/g))].sort();

  it('the check and the build refuse the same tokens, at the same places', async () => {
    const app = built(consumerOf('', 'Database', 'Logger'));
    const check = headsOf(checkOf(app).join('\n'));
    expect(check).toHaveLength(4);
    expect(headsOf(String(await answerOf(app, 'esbuild')))).toEqual(check);
    expect(check[0]).toMatch(/NEO_TOKEN_BOUNDARY_UNSUPPORTED: manifest-absent @acme\/infra Database$/);
  });

  it('the message of a class does not send to a manifest, which lists no class', () => {
    const blocks = checkOf(built(consumerOf('', 'Database', 'Logger')));
    expect(blocks.length).toBeGreaterThanOrEqual(2);
    const [ofClass, ofInterface] = blocks;
    expect(ofClass).toContain('a tokens manifest lists no class');
    expect(ofClass).not.toContain('--tokens-manifest');
    expect(ofInterface).toContain('--tokens-manifest');
  });

  it('the fix works: tokens declared in the application over the types of the package', async () => {
    const refused = checkOf(built(consumerOf('', 'Database', 'Logger'))).join('\n');
    expect(refused).toContain('class MyService extends PackageService {}');
    const app = built(consumerOf('class AppDatabase extends Database {}\ninterface AppLogger extends Logger {}\n', 'AppDatabase', 'AppLogger'));
    expect({ check: checkOf(app), answer: await answerOf(app, 'esbuild') }).toEqual({ check: [], answer: 'log:rows' });
  });
});

describe('a refused registration of a partial', () => {
  it('stops the transform of the container that extends it, with its own position and fix', () => {
    const dir = workspace.tempDir('neosyringe-refused-partial-');
    const project = workspace.writeTsconfig(dir);
    workspace.writeFiles(dir, {
      'partial.ts': "import { definePartialConfig } from '@djodjonx/neosyringe';\nexport class Known {}\nexport const part = definePartialConfig({\n  injections: [{ token: Known }, { token: 'config' as never, provider: Known }],\n});\n",
      'app.ts': "import { defineBuilderConfig } from '@djodjonx/neosyringe';\nimport { part } from './partial';\nexport const container = defineBuilderConfig({ extends: [part] });\n",
    });
    workspace.chdir(dir);
    const result = outcome(() => workspace.vite(project).transform(path.join(dir, 'app.ts')));
    expect(result).toMatch(/^error: partial\.ts:4:\d+ error NEO_TOKEN_UNSUPPORTED\n.*\nFix: /s);
  });

  // The partial registers nothing the build can write, so its import is unused in the generated file and esbuild drops it.
  it('fails the bundle even when no module imports the partial any more, and says it once', async () => {
    const app = monorepo({
      'src/part.ts': "import { definePartialConfig } from '@djodjonx/neosyringe';\nexport class Known {}\nexport const part = definePartialConfig({ injections: [{ token: 'config' as never, provider: Known }] });\n",
      'src/main.ts': "import { defineBuilderConfig } from '@djodjonx/neosyringe';\nimport { part } from './part';\nexport const container = defineBuilderConfig({ extends: [part] });\nexport const answer = 'an empty container';\n",
    }, {});
    const answer = String(await answerOf(app, 'esbuild'));
    expect(answer.match(/src\/part\.ts:3:\d+ error NEO_TOKEN_UNSUPPORTED/g) ?? []).toHaveLength(1);
  });

  it('is watched by the module that reports it', () => {
    const dir = workspace.tempDir('neosyringe-watched-partial-');
    const project = workspace.writeTsconfig(dir);
    workspace.writeFiles(dir, {
      'partial.ts': "import { definePartialConfig } from '@djodjonx/neosyringe';\nexport class Known {}\nexport const part = definePartialConfig({ injections: [{ token: 'config' as never, provider: Known }] });\n",
      'app.ts': "import { defineBuilderConfig } from '@djodjonx/neosyringe';\nimport { part } from './partial';\nexport const container = defineBuilderConfig({ extends: [part] });\n",
    });
    workspace.chdir(dir);
    const watched: string[] = [];
    outcome(() => workspace.vite(project).transform(path.join(dir, 'app.ts'), undefined, { addWatchFile: (file: string) => watched.push(path.basename(file)) }));
    // The file of the error is watched, and each file is given once.
    expect(watched).toEqual(expect.arrayContaining(['tsconfig.json', 'partial.ts']));
    expect(new Set(watched).size).toBe(watched.length);
  });

  const IMPORTS = "import { defineBuilderConfig, definePartialConfig, useInterface } from '@djodjonx/neosyringe';\n";
  /** A partial whose one registration no build can write: a token with no name. */
  const refusedPartial = (name: string): string => `${IMPORTS}export class Known { readonly value = 'known'; }
export const ${name} = definePartialConfig({ injections: [{ token: 'config' as never, provider: Known }] });
`;
  const containerOver = (name: string, from: string): string => `${IMPORTS}import { ${name} } from '${from}';
export const container = defineBuilderConfig({ extends: [${name}] });
`;

  /** The text of each error of an esbuild build, which collects the errors of every module. */
  async function errorsOf(app: string): Promise<string[]> {
    try {
      await bundle(app, 'esbuild');
      return [];
    } catch (error) {
      return (error as { errors: { text: string }[] }).errors.map((one) => one.text);
    }
  }

  it('reaches the container through a partial of a partial, at its own position', async () => {
    const app = monorepo({
      'src/leaf.ts': refusedPartial('leaf'),
      'src/mid.ts': `${IMPORTS}import { leaf } from './leaf';\nexport const mid = definePartialConfig({ extends: [leaf], injections: [] });\n`,
      'src/main.ts': `${containerOver('mid', './mid')}export const answer = 'an empty container';\n`,
    }, {});
    expect(await answerOf(app, 'esbuild')).toMatch(/src\/leaf\.ts:3:\d+ error NEO_TOKEN_UNSUPPORTED\n.*\nFix: /);
  });

  it('of a linked partial stops the container too, at its position in the package', async () => {
    const app = monorepo(
      { 'src/main.ts': `${containerOver('part', '@acme/infra')}export const answer = 'an empty container';\n` },
      { '@acme/infra': { manifest: { dependencies: { '@djodjonx/neosyringe': '*' } }, files: { 'src/index.ts': refusedPartial('part') } } },
    );
    expect(await answerOf(app, 'esbuild')).toMatch(/infra\/src\/index\.ts:3:\d+ error NEO_TOKEN_UNSUPPORTED\n.*\nFix: /);
  });

  it('reports the wrong provider of a partial there, with its fix', async () => {
    const app = monorepo({
      'src/part.ts': `${IMPORTS}export interface Logger { log(message: string): string }
export class Clock { now(): number { return 1; } }
export const part = definePartialConfig({ injections: [{ token: useInterface<Logger>(), provider: Clock }] });
`,
      'src/main.ts': `${containerOver('part', './part')}export const answer = 'built';\n`,
    }, {});
    expect(await answerOf(app, 'esbuild')).toMatch(/src\/part\.ts:4:\d+ error type-mismatch\n.*\nFix: /);
  });

  it('is printed once when the imported partial is refused, and the other module still fails naming it', async () => {
    const app = monorepo({
      'src/leaf.ts': refusedPartial('leaf'),
      'src/a.ts': containerOver('leaf', './leaf'),
      'src/main.ts': "import { container } from './a';\nimport { leaf } from './leaf';\nexport const answer = [container, leaf].length;\n",
    }, {});
    const errors = await errorsOf(app);
    const blocks = errors.filter((text) => /src\/leaf\.ts:3:\d+ error NEO_TOKEN_UNSUPPORTED/.test(text));
    expect({ failed: errors.length, blocks: blocks.length }).toEqual({ failed: 2, blocks: 1 });
    expect(errors.find((text) => !blocks.includes(text))).toContain('src/leaf.ts');
  });

  it('is printed once for two containers that extend it, and the second still fails naming it', async () => {
    const app = monorepo({
      'src/part.ts': refusedPartial('part'),
      'src/a.ts': containerOver('part', './part'),
      'src/b.ts': containerOver('part', './part'),
      'src/main.ts': "import { container as a } from './a';\nimport { container as b } from './b';\nexport const answer = [a, b].length;\n",
    }, {});
    const errors = await errorsOf(app);
    const blocks = errors.filter((text) => /src\/part\.ts:3:\d+ error NEO_TOKEN_UNSUPPORTED/.test(text));
    expect({ failed: errors.length, blocks: blocks.length }).toEqual({ failed: 2, blocks: 1 });
    expect(errors.find((text) => !blocks.includes(text))).toMatch(/src\/[ab]\.ts: .*src\/part\.ts/);
  });

  it('is printed again by the next build of the same plugin', () => {
    const dir = workspace.tempDir('neosyringe-reported-again-');
    const project = workspace.writeTsconfig(dir);
    workspace.writeFiles(dir, {
      'part.ts': "import { definePartialConfig } from '@djodjonx/neosyringe';\nexport class Known {}\nexport const part = definePartialConfig({ injections: [{ token: 'config' as never, provider: Known }] });\n",
      'a.ts': "import { defineBuilderConfig } from '@djodjonx/neosyringe';\nimport { part } from './part';\nexport const a = defineBuilderConfig({ extends: [part] });\n",
      'b.ts': "import { defineBuilderConfig } from '@djodjonx/neosyringe';\nimport { part } from './part';\nexport const b = defineBuilderConfig({ extends: [part] });\n",
    });
    workspace.chdir(dir);
    const hooks = workspace.vite(project);
    const transform = (file: string): string => outcome(() => hooks.transform(path.join(dir, file)));
    const block = /part\.ts:3:\d+ error NEO_TOKEN_UNSUPPORTED/;
    hooks.buildStart();
    expect(transform('a.ts')).toMatch(block);
    expect(transform('b.ts')).not.toMatch(block);
    hooks.buildStart();
    expect(transform('b.ts')).toMatch(block);
  });

  it('is printed by each build of a watch build, which answers once the partial is corrected', async () => {
    const part = (registration: string, head = ''): string =>
      `${IMPORTS}${head}import { Known } from './known';\nexport const part = definePartialConfig({ injections: [${registration}] });\n`;
    const refused = "{ token: 'config' as never, provider: Known }";
    const app = monorepo({
      'src/known.ts': "export class Known { readonly value = 'known'; }\n",
      'src/part.ts': part(refused),
      'src/main.ts': `${containerOver('part', './part')}import { Known } from './known';\nexport const answer = container.resolve(Known).value;\n`,
    }, {});
    workspace.chdir(app);
    const watcher = await viteBuild({
      root: app,
      configFile: false,
      logLevel: 'silent',
      plugins: [neoSyringePlugin.vite({ project: path.join(app, 'tsconfig.json') })],
      build: { ssr: path.join(app, 'src/main.ts'), outDir: 'dist', minify: false, watch: {} },
    });
    if (!('on' in watcher)) throw new Error('no watcher');
    const results: string[] = [];
    let wake = (): void => undefined;
    watcher.on('event', (event) => {
      if (event.code === 'ERROR') results.push(event.error.message);
      else if (event.code === 'BUNDLE_END') results.push('BUILT');
      else return;
      wake();
    });
    let read = 0;
    /** The next build that ended: the text of its error, or `BUILT`. */
    const next = async (): Promise<string> => {
      while (results.length === read) await new Promise<void>((resolve) => { wake = resolve; });
      return results[read++] ?? '';
    };
    try {
      expect(await next()).toMatch(/src\/part\.ts:3:\d+ error NEO_TOKEN_UNSUPPORTED\n.*\nFix: /);
      workspace.writeFiles(app, { 'src/part.ts': part(refused, '// one line more\n') });
      expect(await next()).toMatch(/src\/part\.ts:4:\d+ error NEO_TOKEN_UNSUPPORTED\n.*\nFix: /);
      workspace.writeFiles(app, { 'src/part.ts': part('{ token: Known }') });
      expect(await next()).toBe('BUILT');
      const built = await import(/* @vite-ignore */ pathToFileURL(path.join(app, 'dist/main.js')).href) as { answer: unknown };
      expect(built.answer).toBe('known');
    } finally {
      await watcher.close();
    }
  });
});
