import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, it, expect } from 'vitest';
import * as ts from 'typescript';
import { Analyzer } from '../../src/analyzer/index';
import { GraphValidator } from '../../src/generator/GraphValidator';
import { Generator } from '../../src/generator/Generator';
import { analysisContext } from '../helpers/analysisContext';

describe('Legacy Container Integration', () => {
  const createProgram = (fileName: string, fileContent: string) => {
    const compilerHost = ts.createCompilerHost({});
    const originalGetSourceFile = compilerHost.getSourceFile;

    compilerHost.getSourceFile = (name, languageVersion) => {
      if (name === fileName) {
        return ts.createSourceFile(fileName, fileContent, languageVersion);
      }
      return originalGetSourceFile(name, languageVersion);
    };

    return ts.createProgram([fileName], {}, compilerHost);
  };

  describe('declareContainerTokens', () => {
    it('should extract tokens from declareContainerTokens type argument', () => {
      const fileName = 'legacy-tokens.ts';
      const fileContent = `
        import { defineBuilderConfig, declareContainerTokens } from '@djodjonx/neosyringe';
        function defineBuilderConfig(config: any) { return config; }
        function declareContainerTokens<T>(container: any): T { return container; }

        class AuthService { validate() {} }
        class UserRepository { find() {} }
        class CacheService { get() {} }

        const tsyringeContainer = {}; // Simulated tsyringe

        const legacy = declareContainerTokens<{
          AuthService: AuthService;
          UserRepository: UserRepository;
          CacheService: CacheService;
        }>(tsyringeContainer);

        class NewService {
          constructor(
            private auth: AuthService,
            private repo: UserRepository
          ) {}
        }

        export const container = defineBuilderConfig({
          useContainer: legacy,
          injections: [
            { token: NewService }
          ]
        });
      `;

      const program = createProgram(fileName, fileContent);
      const analyzer = new Analyzer(program, analysisContext());
      const graph = analyzer.extract();

      // Verify all legacy tokens are detected
      expect(graph.parentProvidedTokens).toBeDefined();
      const hasParentToken = (name: string) => Array.from(graph.parentProvidedTokens!).some((t: any) => t.includes(name));
      
      expect(hasParentToken('AuthService')).toBe(true);
      expect(hasParentToken('UserRepository')).toBe(true);
      expect(hasParentToken('CacheService')).toBe(true);

      // Verify legacy container reference is stored
      expect(graph.legacyContainers).toBeDefined();
      expect(graph.legacyContainers!.includes('legacy')).toBe(true);

      // Validation should pass
      const validator = new GraphValidator();
      expect(() => validator.validate(graph)).not.toThrow();
    });

    it('should fail validation if legacy token is not declared', () => {
      const fileName = 'missing-legacy.ts';
      const fileContent = `
        import { defineBuilderConfig, declareContainerTokens } from '@djodjonx/neosyringe';
        function defineBuilderConfig(config: any) { return config; }
        function declareContainerTokens<T>(container: any): T { return container; }

        class AuthService { validate() {} }
        class MissingService { doSomething() {} }  // Not declared in legacy!

        const legacy = declareContainerTokens<{
          AuthService: AuthService;
          // MissingService NOT declared!
        }>({});

        class NewService {
          constructor(
            private auth: AuthService,
            private missing: MissingService  // This will fail!
          ) {}
        }

        export const container = defineBuilderConfig({
          useContainer: legacy,
          injections: [
            { token: NewService }
          ]
        });
      `;

      const program = createProgram(fileName, fileContent);
      const analyzer = new Analyzer(program, analysisContext());
      const graph = analyzer.extract();

      const validator = new GraphValidator();
      expect(() => validator.validate(graph)).toThrow(/Missing injection.*MissingService/);
    });

    it('should prevent duplicate registration of legacy tokens', () => {
      const fileName = 'duplicate-legacy.ts';
      const fileContent = `
        import { defineBuilderConfig, declareContainerTokens } from '@djodjonx/neosyringe';
        function defineBuilderConfig(config: any) { return config; }
        function declareContainerTokens<T>(container: any): T { return container; }

        class AuthService { validate() {} }
        class MyAuthService { validate() {} }

        const legacy = declareContainerTokens<{
          AuthService: AuthService;
        }>({});

        export const container = defineBuilderConfig({
          useContainer: legacy,
          injections: [
            { token: AuthService, provider: MyAuthService }  // Duplicate!
          ]
        });
      `;

      const program = createProgram(fileName, fileContent);
      const analyzer = new Analyzer(program, analysisContext());
      const graph = analyzer.extract();

      const validator = new GraphValidator();
      expect(() => validator.validate(graph)).toThrow(/Duplicate registration.*AuthService.*parent/);
    });
  });

  describe('Generator with Legacy Containers', () => {
    it('should generate code with legacy container delegation', () => {
      const fileName = 'generate-legacy.ts';
      const fileContent = `
        import { defineBuilderConfig, declareContainerTokens } from '@djodjonx/neosyringe';
        function defineBuilderConfig(config: any) { return config; }
        function declareContainerTokens<T>(container: any): T { return container; }

        class AuthService { validate() {} }

        const tsyringeContainer = {};

        const legacy = declareContainerTokens<{
          AuthService: AuthService;
        }>(tsyringeContainer);

        class NewService {
          constructor(private auth: AuthService) {}
        }

        export const container = defineBuilderConfig({
          name: 'MyApp',
          useContainer: legacy,
          injections: [
            { token: NewService }
          ]
        });
      `;

      const program = createProgram(fileName, fileContent);
      const analyzer = new Analyzer(program, analysisContext());
      const graph = analyzer.extract();

      const generator = new Generator(graph);
      const code = generator.generate();

      // Should include legacy container in constructor
      expect(code).toContain('[legacy]');
      expect(code).toContain('"MyApp"');

      // Should have resolve logic for legacy delegation
      expect(code).toContain('this.legacy');
      expect(code).toContain('legacyContainer.resolve');
    });
  });

  describe('Mixed NeoSyringe and Legacy', () => {
    it('should allow mixing NeoSyringe and legacy dependencies', () => {
      const fileName = 'mixed.ts';
      const fileContent = `
        import { defineBuilderConfig, declareContainerTokens, useInterface } from '@djodjonx/neosyringe';
        function defineBuilderConfig(config: any) { return config; }
        function declareContainerTokens<T>(container: any): T { return container; }
        function useInterface<T>(): any { return null; }

        // Legacy types
        class AuthService { validate() {} }

        // New types
        interface ILogger { log(msg: string): void; }
        class ConsoleLogger implements ILogger { log(msg: string) {} }

        const legacy = declareContainerTokens<{
          AuthService: AuthService;
        }>({});

        class UserService {
          constructor(
            private auth: AuthService,  // From legacy!
            private logger: ILogger     // From neo-syringe!
          ) {}
        }

        export const container = defineBuilderConfig({
          useContainer: legacy,
          injections: [
            { token: useInterface<ILogger>(), provider: ConsoleLogger },
            { token: UserService }
          ]
        });
      `;

      const program = createProgram(fileName, fileContent);
      const analyzer = new Analyzer(program, analysisContext());
      const graph = analyzer.extract();

      // Should have ILogger as local node
      const hasLogger = Array.from(graph.nodes.keys()).some(k => k.includes('ILogger'));
      expect(hasLogger).toBe(true);

      // Should have AuthService in parent tokens
      const hasParentToken = (name: string) => Array.from(graph.parentProvidedTokens!).some((t: any) => t.includes(name));
      expect(hasParentToken('AuthService')).toBe(true);

      // Validation should pass
      const validator = new GraphValidator();
      expect(() => validator.validate(graph)).not.toThrow();
    });

    it('should handle multiple legacy containers', () => {
      const fileName = 'multi-legacy.ts';
      const fileContent = `
        import { defineBuilderConfig, declareContainerTokens } from '@djodjonx/neosyringe';
        function defineBuilderConfig(config: any) { return config; }
        function declareContainerTokens<T>(container: any): T { return container; }

        class AuthService {}
        class CacheService {}

        // First legacy (e.g., tsyringe)
        const authLegacy = declareContainerTokens<{
          AuthService: AuthService;
        }>({});

        // We can only use ONE useContainer at a time
        // But we can nest containers

        const parentContainer = defineBuilderConfig({
          useContainer: authLegacy,
          injections: []
        });

        class NewService {
          constructor(private auth: AuthService) {}
        }

        export const container = defineBuilderConfig({
          useContainer: parentContainer,  // Inherits authLegacy transitively
          injections: [
            { token: NewService }
          ]
        });
      `;

      const program = createProgram(fileName, fileContent);
      const analyzer = new Analyzer(program, analysisContext());
      const graph = analyzer.extract();

      // AuthService should be available (transitively)
      const hasParentToken = (name: string) => Array.from(graph.parentProvidedTokens!).some((t: any) => t.includes(name));
      expect(hasParentToken('AuthService')).toBe(true);

      // Validation should pass
      const validator = new GraphValidator();
      expect(() => validator.validate(graph)).not.toThrow();
    });
  });
});


// The old container gets a declared class itself. Every other entry that a service, a factory or an alias takes is
// refused: the old container has no key for it.

const MARKERS = [
  'export function defineBuilderConfig(config: any): any { return config; }',
  'export function definePartialConfig(config: any): any { return config; }',
  'export function useInterface<T>(): any { return null; }',
  'export function declareContainerTokens<T extends object>(container?: unknown): T { return container as T; }',
].join('\n');

const IMPORTS = `import { declareContainerTokens, defineBuilderConfig, definePartialConfig, useInterface } from '@djodjonx/neosyringe';\n`;

const projects: string[] = [];
afterEach(() => {
  for (const dir of projects.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A project on disk, so a package of `node_modules` resolves as it does in a user's build. */
function project(files: Record<string, string>): Analyzer {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'neo-declared-')));
  projects.push(root);
  const sources: string[] = [];
  for (const [name, text] of Object.entries({ 'neo.ts': MARKERS, ...files })) {
    const full = path.join(root, name);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, text);
    if (name.endsWith('.ts') && !name.startsWith('node_modules/')) sources.push(full);
  }
  const program = ts.createProgram(sources, {
    // The smallest lib: parsing the default one, DOM included, was most of the cost of a program here.
    lib: ['lib.es5.d.ts'],
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    strict: true,
    skipLibCheck: true,
    types: [],
    noEmit: true,
    baseUrl: root,
    paths: { '@djodjonx/neosyringe': ['./neo.ts'] },
  });
  return new Analyzer(program, analysisContext({ root }));
}

/** The errors of the whole project, as `[code, message]`. */
function refusals(analyzer: Analyzer): { code: string | undefined; message: string }[] {
  return analyzer.extractAllErrors().map((error) => ({ code: error.code, message: error.message }));
}

/** The code generated for the container of `app.ts` that has a parent. */
function generated(analyzer: Analyzer): string {
  const graph = analyzer.extractAll().find((item) => item.legacyContainers !== undefined);
  if (!graph) throw new Error('no container with useContainer');
  return new Generator(graph, { directSymbolNames: true }).generate();
}

function expectRefused(found: { code: string | undefined; message: string }[], fragments: string[][]): void {
  expect(found.map((error) => error.code)).toEqual(fragments.map(() => 'NEO_TOKEN_UNSUPPORTED'));
  fragments.forEach((wanted, index) => {
    for (const fragment of [...wanted, 'declareContainerTokens', 'useFactory: true']) {
      expect(found[index]?.message).toContain(fragment);
    }
  });
}

const PORT = 'export interface ILog { log(): void }\n';
const DECLARE_PORT = 'const legacy = declareContainerTokens<{ ILog: ILog }>({});\n';

describe('a declared entry that is not a class generated code can name', () => {
  it('refuses an interface parameter', () => {
    const found = refusals(project({
      'app.ts': `${IMPORTS}${PORT}${DECLARE_PORT}
        export class S { constructor(readonly log: ILog) {} }
        export class O { constructor(readonly maybe?: ILog) {} }
        export const app = defineBuilderConfig({ useContainer: legacy, injections: [{ token: S }, { token: O }] });
      `,
    }));
    expectRefused(found, [
      ["'ILog'", "'S'", "parameter 'log'"],
      ["'ILog'", "'O'", "parameter 'maybe'"],
    ]);
  });

  it('refuses an interface factory dependency', () => {
    const found = refusals(project({
      'app.ts': `${IMPORTS}${PORT}${DECLARE_PORT}
        export interface IOne { one: number }
        export interface IEvery { every: number }
        export const app = defineBuilderConfig({ useContainer: legacy, injections: [
          { token: useInterface<IOne>(), useFactory: true, dependencies: [useInterface<ILog>()], provider: () => ({ one: 1 }) },
          { token: useInterface<IEvery>(), useFactory: true, dependencies: [{ all: useInterface<ILog>() }], provider: () => ({ every: 1 }) },
        ] });
      `,
    }));
    expectRefused(found, [
      ["'ILog'", "'IOne'", 'dependencies'],
      ["'ILog'", "'IEvery'", 'dependencies'],
    ]);
  });

  it('refuses an interface alias target', () => {
    const found = refusals(project({
      'app.ts': `${IMPORTS}${PORT}${DECLARE_PORT}
        export interface IOther { log(): void }
        export const app = defineBuilderConfig({ useContainer: legacy, injections: [
          { token: useInterface<IOther>(), useExisting: useInterface<ILog>() },
        ] });
      `,
    }));
    expectRefused(found, [["'ILog'", "'IOther'", 'alias']]);
  });

  it('refuses in an extended partial', () => {
    const files = (host: string): Record<string, string> => ({
      'part.ts': `${IMPORTS}${PORT}
        export class S { constructor(readonly log: ILog) {} }
        export const part = definePartialConfig({ expects: [useInterface<ILog>()], injections: [{ token: S }] });
      `,
      'app.ts': `${IMPORTS}
        import { part, type ILog } from './part';
        ${DECLARE_PORT}
        ${host}
      `,
    });
    const direct = refusals(project(files('export const app = defineBuilderConfig({ useContainer: legacy, extends: [part], injections: [] });')));
    expectRefused(direct, [["'ILog'", "'S'", "parameter 'log'"]]);
    const viaParent = refusals(project(files(`
      const parent = defineBuilderConfig({ useContainer: legacy, injections: [] });
      export const app = defineBuilderConfig({ useContainer: parent, extends: [part], injections: [] });
    `)));
    expectRefused(viaParent, [["'ILog'", "'S'", "parameter 'log'"]]);
  });

  it('refuses a generic instance', () => {
    const found = refusals(project({
      'app.ts': `${IMPORTS}
        export class User { id = 1 }
        export class Repo<T> { items: T[] = [] }
        const legacy = declareContainerTokens<{ Users: Repo<User> }>({});
        export class S { constructor(readonly users: Repo<User>) {} }
        export const app = defineBuilderConfig({ useContainer: legacy, injections: [{ token: S }] });
      `,
    }));
    expectRefused(found, [['Repo<User>', "'S'", "parameter 'users'", 'generic']]);
  });

  it('import by exported name', () => {
    const analyzer = project({
      'lib.ts': `
        class Auth { a = 1 }
        export { Auth as AuthService };
        export default class Store { s = 1 }
        class Hidden { h = 1 }
        export type { Hidden };
        class Secret { x = 1 }
        export function open(): Secret { return new Secret(); }
      `,
      'app.ts': `${IMPORTS}
        import Store, { open, type AuthService, type Hidden } from './lib';
        class Own { o = 1 }
        const legacy = declareContainerTokens<{
          Auth: AuthService;
          Store: Store;
          Hidden: Hidden;
          Secret: ReturnType<typeof open>;
          Own: Own;
        }>({});
        export class Good { constructor(readonly auth: AuthService, readonly store: Store, readonly own: Own) {} }
        export class TypeOnly { constructor(readonly hidden: Hidden) {} }
        export class Private { constructor(readonly secret: ReturnType<typeof open>) {} }
        export const app = defineBuilderConfig({
          useContainer: legacy,
          injections: [{ token: Good }, { token: TypeOnly }, { token: Private }],
        });
      `,
    });
    expectRefused(refusals(analyzer), [
      ["'Hidden'", "'TypeOnly'", 'export'],
      ["'Secret'", "'Private'", 'export'],
    ]);
    const code = generated(project({
      'lib.ts': `
        class Auth { a = 1 }
        export { Auth as AuthService };
        export default class Store { s = 1 }
      `,
      'app.ts': `${IMPORTS}
        import Store, { type AuthService } from './lib';
        class Own { o = 1 }
        const legacy = declareContainerTokens<{ Auth: AuthService; Store: Store; Own: Own }>({});
        export class Good { constructor(readonly auth: AuthService, readonly store: Store, readonly own: Own) {} }
        export const app = defineBuilderConfig({ useContainer: legacy, injections: [{ token: Good }] });
      `,
    }));
    const namespace = /import \* as (\w+) from '\.\/lib';/.exec(code)?.[1];
    expect(namespace, code).toBeDefined();
    expect(code).toContain(`>(${namespace}.AuthService)`);
    expect(code).toContain(`>(${namespace}.default)`);
    expect(code).toContain('>(Own)');
  });

  it('refuses only taken entries', () => {
    const found = refusals(project({
      'app.ts': `${IMPORTS}${PORT}
        export interface IUnused { unused: number }
        export class Undeclared { u = 1 }
        const legacy = declareContainerTokens<{ ILog: ILog; IUnused: IUnused }>({});
        export class S { constructor(readonly log: ILog) {} }
        export class M { constructor(readonly other: Undeclared) {} }
        export const app = defineBuilderConfig({ useContainer: legacy, injections: [{ token: S }, { token: M }] });
        app.resolve(useInterface<IUnused>());
      `,
    }));
    expect(found.map((error) => error.code).sort()).toEqual(['NEO_MISSING_PROVIDER', 'NEO_TOKEN_UNSUPPORTED']);
    expect(found.map((error) => error.message).join('\n')).not.toContain('IUnused');
  });

  it('refuses a private package class', () => {
    const analyzer = project({
      'node_modules/oldlib/package.json': JSON.stringify({ name: 'oldlib', version: '1.0.0', types: 'index.d.ts' }),
      'node_modules/oldlib/dist/mailer.d.ts': 'export declare class Mailer { sent: number; }\n',
      'node_modules/oldlib/dist/secret.d.ts': 'export declare class Secret { key: string; }\n',
      'node_modules/oldlib/index.d.ts': `
        import type { Secret } from './dist/secret';
        export { Mailer } from './dist/mailer';
        export declare function open(): Secret;
      `,
      'app.ts': `${IMPORTS}
        import { Mailer, open } from 'oldlib';
        const legacy = declareContainerTokens<{ Mailer: Mailer; Secret: ReturnType<typeof open> }>({});
        export class Good { constructor(readonly mailer: Mailer) {} }
        export class Bad { constructor(readonly secret: ReturnType<typeof open>) {} }
        export const app = defineBuilderConfig({ useContainer: legacy, injections: [{ token: Good }, { token: Bad }] });
      `,
    });
    expectRefused(refusals(analyzer), [["'Secret'", "'Bad'", "parameter 'secret'"]]);
  });

  it('refuses a class behind a type-only star', () => {
    const analyzer = project({
      'node_modules/oldlib/package.json': JSON.stringify({ name: 'oldlib', version: '1.0.0', types: 'index.d.ts' }),
      'node_modules/oldlib/impl.d.ts': 'export declare class Mailer { sent: number; }\n',
      'node_modules/oldlib/sender.d.ts': 'export declare class Sender { to: string; }\n',
      'node_modules/oldlib/clock.d.ts': 'export declare class Clock { now: number; }\n',
      // An alias brought by `export type *`, a named re-export of what `export type *` brought, and a value star.
      'node_modules/oldlib/mid.d.ts': "export { Mailer } from './impl';\n",
      'node_modules/oldlib/types.d.ts': "export type * from './sender';\n",
      'node_modules/oldlib/values.d.ts': "export { Clock } from './clock';\n",
      'node_modules/oldlib/index.d.ts': `
        export type * from './mid';
        export { Sender } from './types';
        export * from './values';
      `,
      'app.ts': `${IMPORTS}
        import { type Mailer, type Sender, Clock } from 'oldlib';
        const legacy = declareContainerTokens<{ Mailer: Mailer; Sender: Sender; Clock: Clock }>({});
        export class M { constructor(readonly mailer: Mailer) {} }
        export class S { constructor(readonly sender: Sender) {} }
        export class C { constructor(readonly clock: Clock) {} }
        export const app = defineBuilderConfig({ useContainer: legacy, injections: [{ token: M }, { token: S }, { token: C }] });
      `,
    });
    expectRefused(refusals(analyzer), [["'Mailer'", "'M'", 'export'], ["'Sender'", "'S'", 'export']]);
  });

  const multiCases = (): [string, string][] => {
    const multi = '{ token: useInterface<ILog>(), provider: A, multi: true }';
    const head = `${IMPORTS}${PORT}export class A implements ILog { log() {} }\n${DECLARE_PORT}`;
    const log = `${IMPORTS}export class Log { n = 1 }\nconst legacy = declareContainerTokens<{ Log: Log }>({});\n`;
    const ofLog = '{ token: Log, multi: true }';
    const cases: [string, string][] = [];
    // An optional parameter is read like a required one: the generated read of a multi token throws.
    for (const mark of ['', '?']) {
      const taking = (type: string): string => `export class S { constructor(readonly log${mark}: ${type}) {} }\n`;
      cases.push(
        [`class${mark}`, `${log}${taking('Log')}
          export const app = defineBuilderConfig({ useContainer: legacy, injections: [${ofLog}, { token: S }] });`],
        [`class${mark}, taken in the partial of the multi`, `${log}${taking('Log')}
          const part = definePartialConfig({ injections: [${ofLog}, { token: S }] });
          export const app = defineBuilderConfig({ useContainer: legacy, extends: [part], injections: [] });`],
        [`class${mark}, child of the declared container`, `${log}${taking('Log')}
          const parent = defineBuilderConfig({ useContainer: legacy, injections: [] });
          export const app = defineBuilderConfig({ useContainer: parent, injections: [${ofLog}, { token: S }] });`],
        [`interface${mark}`, `${head}${taking('ILog')}
          export const app = defineBuilderConfig({ useContainer: legacy, injections: [${multi}, { token: S }] });`],
        [`interface${mark}, multi in a partial`, `${head}${taking('ILog')}
          const part = definePartialConfig({ injections: [${multi}] });
          export const app = defineBuilderConfig({ useContainer: legacy, extends: [part], injections: [{ token: S }] });`],
      );
    }
    return cases;
  };

  it.each(multiCases())('refuses a single parameter of a token that only has multi registrations: %s', (name, app) => {
    const found = refusals(project({ 'app.ts': app }));
    expect(found.map((error) => error.code), name).toEqual(['NEO_MULTI_REQUIRES_RESOLVE_ALL']);
    // A partial refuses its own required parameter alone, and it does not see the declaration.
    const alone = name === 'class, taken in the partial of the multi';
    expect(found[0]?.message, name).toMatch(alone ? /parameter 'log' of 'S'/ : /parameter 'log' of 'S'[\s\S]*out of declareContainerTokens/);
  });

  it('names a relative declaration file by a path on a Windows drive', () => {
    const files = new Map([
      ['C:/proj/neo.ts', MARKERS],
      ['C:/proj/src/v/lib.d.ts', 'export declare class Mailer { sent: number; }\n'],
      ['C:/proj/src/app.ts', `${IMPORTS}
        import { Mailer } from './v/lib.js';
        const legacy = declareContainerTokens<{ Mailer: Mailer }>({});
        export class S { constructor(readonly mailer: Mailer) {} }
        export const app = defineBuilderConfig({ useContainer: legacy, injections: [{ token: S }] });
      `],
    ]);
    const options: ts.CompilerOptions = {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      strict: true,
      skipLibCheck: true,
      types: [],
      noEmit: true,
      baseUrl: 'C:/proj',
      paths: { '@djodjonx/neosyringe': ['./neo.ts'] },
    };
    const host = ts.createCompilerHost(options);
    const onDisk = { exists: host.fileExists.bind(host), read: host.readFile.bind(host), source: host.getSourceFile.bind(host) };
    host.getCurrentDirectory = () => 'C:/proj';
    host.directoryExists = undefined;
    host.realpath = (name) => name;
    host.fileExists = (name) => files.has(name) || onDisk.exists(name);
    host.readFile = (name) => files.get(name) ?? onDisk.read(name);
    host.getSourceFile = (name, version) => {
      const text = files.get(name);
      return text === undefined ? onDisk.source(name, version) : ts.createSourceFile(name, text, version, true);
    };
    const program = ts.createProgram(['C:/proj/src/app.ts'], options, host);
    const graph = new Analyzer(program, analysisContext({ root: 'C:/proj' })).extractAll()[0];
    expect([...(graph?.parentClassTokens?.values() ?? [])].map((reference) => reference.path)).toEqual(['C:/proj/src/v/lib.js']);
  });
});
