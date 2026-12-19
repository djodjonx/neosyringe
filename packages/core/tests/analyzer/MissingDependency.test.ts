import { describe, it, expect } from 'vitest';
import * as ts from 'typescript';
import { Analyzer } from '../../src/analyzer/Analyzer';
import { GraphValidator } from '../../src/generator/GraphValidator';
import { analysisContext } from '../helpers/analysisContext';
import { spanTextOf, tracked } from '../helpers/spanText';

/**
 * Tests for missing dependency validation.
 */
describe('MissingDependencyValidator', () => {
  // The lib files are parsed once for the whole file: a program per test would parse them again each time.
  const libFiles = new Map<string, ts.SourceFile>();

  function createProgram(fileName: string, source: string): ts.Program {
    const compilerHost = ts.createCompilerHost({});
    const originalGetSourceFile = compilerHost.getSourceFile;

    compilerHost.getSourceFile = (name, languageVersion) => {
      if (name === fileName) {
        return ts.createSourceFile(name, source, languageVersion, true);
      }
      const known = libFiles.get(name);
      if (known) return known;
      const parsed = originalGetSourceFile.call(compilerHost, name, languageVersion);
      if (parsed) libFiles.set(name, parsed);
      return parsed;
    };

    return tracked(ts.createProgram([fileName], {}, compilerHost));
  }

  describe('partialConfig', () => {
    it('should detect missing constructor dependency in partialConfig', () => {
      const source = `
        import { definePartialConfig } from '@djodjonx/neosyringe';
        class Repository {}

        class UserService {
          constructor(private repo: Repository) {}
        }

        export const partial = definePartialConfig({
          injections: [
            { token: UserService }
          ]
        });
      `;

      const program = createProgram('test.ts', source);
      const analyzer = new Analyzer(program, analysisContext());
      const result = analyzer.extractForFile('test.ts');

      const missingErrors = result.errors.filter(e => e.type === 'missing');
      expect(missingErrors.length).toBeGreaterThan(0);
      expect(missingErrors[0].message).toContain('Repository');
      expect(missingErrors[0].message).toContain('UserService');
    });

    it('should not error when all dependencies are present', () => {
      const source = `
        import { definePartialConfig } from '@djodjonx/neosyringe';
        class Repository {}

        class UserService {
          constructor(private repo: Repository) {}
        }

        export const partial = definePartialConfig({
          injections: [
            { token: Repository },
            { token: UserService }
          ]
        });
      `;

      const program = createProgram('test.ts', source);
      const analyzer = new Analyzer(program, analysisContext());
      const result = analyzer.extractForFile('test.ts');

      const missingErrors = result.errors.filter(e => e.type === 'missing');
      expect(missingErrors.length).toBe(0);
    });

    it('should not flag an unregistered `?` constructor param as missing (optional dependency)', () => {
      const source = `
        import { definePartialConfig } from '@djodjonx/neosyringe';
        class Repository {}

        class UserService {
          constructor(private repo?: Repository) {}
        }

        export const partial = definePartialConfig({
          injections: [
            { token: UserService }
          ]
        });
      `;

      const program = createProgram('test.ts', source);
      const analyzer = new Analyzer(program, analysisContext());
      const result = analyzer.extractForFile('test.ts');

      const missingErrors = result.errors.filter(e => e.type === 'missing');
      expect(missingErrors.length).toBe(0);
    });

    it('should handle multiple missing dependencies', () => {
      const source = `
        import { definePartialConfig } from '@djodjonx/neosyringe';
        class Repository {}
        class Logger {}

        class UserService {
          constructor(
            private repo: Repository,
            private logger: Logger
          ) {}
        }

        export const partial = definePartialConfig({
          injections: [
            { token: UserService }
          ]
        });
      `;

      const program = createProgram('test.ts', source);
      const analyzer = new Analyzer(program, analysisContext());
      const result = analyzer.extractForFile('test.ts');

      const missingErrors = result.errors.filter(e => e.type === 'missing');
      expect(missingErrors.length).toBe(2);
    });
  });

  describe('defineBuilder', () => {
    it('should detect missing dependency not in parent', () => {
      const source = `
        import { defineBuilderConfig } from '@djodjonx/neosyringe';
        class Repository {}
        class Logger {}

        class UserService {
          constructor(private repo: Repository) {}
        }

        const parent = defineBuilderConfig({
          injections: [
            { token: Logger }
          ]
        });

        export const builder = defineBuilderConfig({
          useContainer: parent,
          injections: [
            { token: UserService }
          ]
        });
      `;

      const program = createProgram('test.ts', source);
      const analyzer = new Analyzer(program, analysisContext());
      const result = analyzer.extractForFile('test.ts');

      const missingErrors = result.errors.filter(e => e.type === 'missing');
      expect(missingErrors.length).toBeGreaterThan(0);
      expect(missingErrors[0].message).toContain('Repository');
    });

    it('should resolve dependency from parent', () => {
      const source = `
        import { defineBuilderConfig } from '@djodjonx/neosyringe';
        class Repository {}

        class UserService {
          constructor(private repo: Repository) {}
        }

        const parent = defineBuilderConfig({
          injections: [
            { token: Repository }
          ]
        });

        export const builder = defineBuilderConfig({
          useContainer: parent,
          injections: [
            { token: UserService }
          ]
        });
      `;

      const program = createProgram('test.ts', source);
      const analyzer = new Analyzer(program, analysisContext());
      const result = analyzer.extractForFile('test.ts');

      const missingErrors = result.errors.filter(e => e.type === 'missing');
      expect(missingErrors.length).toBe(0);
    });

    it('should resolve dependency from extends', () => {
      const source = `
        import { defineBuilderConfig, definePartialConfig } from '@djodjonx/neosyringe';
        class Repository {}

        class UserService {
          constructor(private repo: Repository) {}
        }

        const partial = definePartialConfig({
          injections: [
            { token: Repository }
          ]
        });

        export const builder = defineBuilderConfig({
          extends: [partial],
          injections: [
            { token: UserService }
          ]
        });
      `;

      const program = createProgram('test.ts', source);
      const analyzer = new Analyzer(program, analysisContext());
      const result = analyzer.extractForFile('test.ts');

      const missingErrors = result.errors.filter(e => e.type === 'missing');
      expect(missingErrors.length).toBe(0);
    });

    it('should handle recursive extends', () => {
      const source = `
        import { defineBuilderConfig, definePartialConfig } from '@djodjonx/neosyringe';
        class Repository {}
        class Logger {}

        class UserService {
          constructor(
            private repo: Repository,
            private logger: Logger
          ) {}
        }

        const partial1 = definePartialConfig({
          injections: [
            { token: Repository }
          ]
        });

        const partial2 = definePartialConfig({
          injections: [
            { token: Logger }
          ]
        });

        export const builder = defineBuilderConfig({
          extends: [partial1, partial2],
          injections: [
            { token: UserService }
          ]
        });
      `;

      const program = createProgram('test.ts', source);
      const analyzer = new Analyzer(program, analysisContext());
      const result = analyzer.extractForFile('test.ts');

      const missingErrors = result.errors.filter(e => e.type === 'missing');
      expect(missingErrors.length).toBe(0);
    });

    it('should combine parent and extends', () => {
      const source = `
        import { defineBuilderConfig, definePartialConfig } from '@djodjonx/neosyringe';
        class Repository {}
        class Logger {}

        class UserService {
          constructor(
            private repo: Repository,
            private logger: Logger
          ) {}
        }

        const parent = defineBuilderConfig({
          injections: [
            { token: Repository }
          ]
        });

        const partial = definePartialConfig({
          injections: [
            { token: Logger }
          ]
        });

        export const builder = defineBuilderConfig({
          useContainer: parent,
          extends: [partial],
          injections: [
            { token: UserService }
          ]
        });
      `;

      const program = createProgram('test.ts', source);
      const analyzer = new Analyzer(program, analysisContext());
      const result = analyzer.extractForFile('test.ts');

      const missingErrors = result.errors.filter(e => e.type === 'missing');
      expect(missingErrors.length).toBe(0);
    });
  });

  describe('providers', () => {
    it('should check useClass provider', () => {
      const source = `
        import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
        interface IRepository {}
        class Repository {}

        class UserService {
          constructor(private repo: Repository) {}
        }

        export const builder = defineBuilderConfig({
          injections: [
            {
              token: useInterface<IRepository>(),
              provider: { useClass: Repository }
            },
            { token: UserService }
          ]
        });
      `;

      const program = createProgram('test.ts', source);
      const analyzer = new Analyzer(program, analysisContext());
      const result = analyzer.extractForFile('test.ts');

      const missingErrors = result.errors.filter(e => e.type === 'missing');
      // UserService needs Repository, but we only have IRepository
      expect(missingErrors.length).toBeGreaterThan(0);
    });

    it('should ignore useValue provider', () => {
      const source = `
        import { defineBuilderConfig, useProperty } from '@djodjonx/neosyringe';
        class Config {}
        export const builder = defineBuilderConfig({
          injections: [
            {
              token: useProperty<string>(Config, 'apiKey'),
              dependencies: [],
              provider: { useValue: 'test-key' }
            }
          ]
        });
      `;

      const program = createProgram('test.ts', source);
      const analyzer = new Analyzer(program, analysisContext());
      const result = analyzer.extractForFile('test.ts');

      const missingErrors = result.errors.filter(e => e.type === 'missing');
      expect(missingErrors.length).toBe(0);
    });

    it('should check useFactory provider dependencies', () => {
      const source = `
        import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
        interface IUserService {}
        class Repository {}

        export const builder = defineBuilderConfig({
          injections: [
            {
              token: useInterface<IUserService>(),
              provider: {
                useFactory: (repo: Repository) => new UserService(repo)
              }
            }
          ]
        });
      `;

      const program = createProgram('test.ts', source);
      const analyzer = new Analyzer(program, analysisContext());
      const result = analyzer.extractForFile('test.ts');

      // Factory dependencies are handled at runtime via container.resolve()
      // So we don't validate them statically
      const missingErrors = result.errors.filter(e => e.type === 'missing');
      expect(missingErrors.length).toBe(0);
    });
  });

  describe('property tokens', () => {
    it('should not report false missing dependency when primitive param is covered by a useProperty token', () => {
      const source = `
        import { definePartialConfig, useProperty } from '@djodjonx/neosyringe';
        class DatabaseService {
          constructor(private connectionString: string) {}
        }

        export const partial = definePartialConfig({
          injections: [
            {
              token: useProperty<string>(DatabaseService, 'connectionString'),
              dependencies: [],
              provider: { useValue: 'postgres://localhost/db' }
            },
            { token: DatabaseService }
          ]
        });
      `;

      const program = createProgram('test.ts', source);
      const analyzer = new Analyzer(program, analysisContext());
      const result = analyzer.extractForFile('test.ts');

      const missingErrors = result.errors.filter(e => e.type === 'missing');
      expect(missingErrors.length).toBe(0);
    });
  });

  describe('edge cases', () => {
    it('should handle class with no constructor', () => {
      const source = `
        import { defineBuilderConfig } from '@djodjonx/neosyringe';
        class SimpleService {}

        export const builder = defineBuilderConfig({
          injections: [
            { token: SimpleService }
          ]
        });
      `;

      const program = createProgram('test.ts', source);
      const analyzer = new Analyzer(program, analysisContext());
      const result = analyzer.extractForFile('test.ts');

      const missingErrors = result.errors.filter(e => e.type === 'missing');
      expect(missingErrors.length).toBe(0);
    });

    it('should handle constructor with no parameters', () => {
      const source = `
        import { defineBuilderConfig } from '@djodjonx/neosyringe';
        class SimpleService {
          constructor() {}
        }

        export const builder = defineBuilderConfig({
          injections: [
            { token: SimpleService }
          ]
        });
      `;

      const program = createProgram('test.ts', source);
      const analyzer = new Analyzer(program, analysisContext());
      const result = analyzer.extractForFile('test.ts');

      const missingErrors = result.errors.filter(e => e.type === 'missing');
      expect(missingErrors.length).toBe(0);
    });

    it('should skip parameters without type annotation', () => {
      const source = `
        import { defineBuilderConfig } from '@djodjonx/neosyringe';
        class UserService {
          constructor(param) {} // No type annotation
        }

        export const builder = defineBuilderConfig({
          injections: [
            { token: UserService }
          ]
        });
      `;

      const program = createProgram('test.ts', source);
      const analyzer = new Analyzer(program, analysisContext());
      const result = analyzer.extractForFile('test.ts');

      // No error because we can't determine the dependency type
      const missingErrors = result.errors.filter(e => e.type === 'missing');
      expect(missingErrors.length).toBe(0);
    });
  });

  describe('multi-registration as dependency source', () => {
    it('should NOT report missing when dep is satisfied by a multi-registration (modular path)', () => {
      const source = `
        import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
        interface IPlugin { run(): void; }
        interface IRepository { query(): void; }
        class PluginA implements IPlugin { run() {} }
        class PluginB implements IPlugin { run() {} }

        class PluginManager {
          constructor(private plugin: IPlugin) {}
        }

        class DataService {
          constructor(private repo: IRepository) {}
        }

        export const container = defineBuilderConfig({
          injections: [
            { token: useInterface<IPlugin>(), provider: PluginA, multi: true },
            { token: useInterface<IPlugin>(), provider: PluginB, multi: true },
            { token: PluginManager },
            { token: DataService },
          ]
        });
      `;

      const program = createProgram('test.ts', source);
      const analyzer = new Analyzer(program, analysisContext());
      const result = analyzer.extractForFile('test.ts');

      const missingErrors = result.errors.filter(e => e.type === 'missing');
      expect(missingErrors).toHaveLength(1);
      expect(missingErrors[0].context?.tokenText).toContain('IRepository');
    });
  });

  describe('imported classes (cross-file alias resolution)', () => {
    // Reproduces the bug: when a provider is imported from another file,
    // checker.getSymbolAtLocation() returns an alias symbol (ImportSpecifier).
    // ConfigCollector must resolve the alias to find the actual ClassDeclaration,
    // otherwise DependencyAnalyzer cannot traverse the constructor and detect
    // missing dependencies.
    function createMultiFileProgram(files: Record<string, string>): ts.Program {
      const host = ts.createCompilerHost({});
      const orig = host.getSourceFile;
      host.getSourceFile = (name, v) => {
        const key = Object.keys(files).find(k => name.endsWith(k.replace('./', '')));
        if (key) return ts.createSourceFile(name, files[key], v, true);
        return orig.call(host, name, v);
      };
      host.fileExists = (f) => Object.keys(files).some(k => f.endsWith(k.replace('./', ''))) || ts.sys.fileExists(f);
      return tracked(ts.createProgram(Object.keys(files), {}, host));
    }

    it('detects missing injection when provider is a named import', () => {
      // UserService is imported from another file. Its constructor depends on
      // IDatabase which is NOT registered. The LSP must detect this.
      const files: Record<string, string> = {
        'service.ts': `
          interface IDatabase { query(): void; }
          export class UserService {
            constructor(private db: IDatabase) {}
          }
        `,
        'container.ts': `
          import { defineBuilderConfig } from '@djodjonx/neosyringe';
          import { UserService } from './service';
          function defineBuilderConfig(c: any) { return c; }
          export const container = defineBuilderConfig({
            injections: [{ token: UserService }]
          });
        `,
      };

      const program = createMultiFileProgram(files);
      const analyzer = new Analyzer(program, analysisContext());
      const result = analyzer.extractForFile('container.ts');

      const missingErrors = result.errors.filter(e => e.type === 'missing');
      expect(missingErrors.length).toBeGreaterThan(0);
      expect(missingErrors[0].message).toContain('IDatabase');
    });

    it('detects missing injection when provider is a default import', () => {
      const files: Record<string, string> = {
        'login.ts': `
          interface ITokenService { verify(t: string): boolean; }
          export default class Login {
            constructor(private tokenService: ITokenService) {}
          }
        `,
        'container.ts': `
          import { defineBuilderConfig } from '@djodjonx/neosyringe';
          import Login from './login';
          function defineBuilderConfig(c: any) { return c; }
          export const container = defineBuilderConfig({
            injections: [{ token: Login }]
          });
        `,
      };

      const program = createMultiFileProgram(files);
      const analyzer = new Analyzer(program, analysisContext());
      const result = analyzer.extractForFile('container.ts');

      const missingErrors = result.errors.filter(e => e.type === 'missing');
      expect(missingErrors.length).toBeGreaterThan(0);
      expect(missingErrors[0].message).toContain('ITokenService');
    });
  });
  describe('a required constructor parameter of a multi-only token', () => {
    const HEAD = `
      import { defineBuilderConfig, definePartialConfig, useInterface } from '@djodjonx/neosyringe';
      interface IPlugin { run(): void; }
      class P1 implements IPlugin { run() {} }
      class P2 implements IPlugin { run() {} }
      class One { constructor(public p: IPlugin) {} }
    `;
    const multiErrors = (source: string) =>
      new Analyzer(createProgram('test.ts', source), analysisContext()).extractForFile('test.ts').errors
        .filter((error) => error.code === 'NEO_MULTI_REQUIRES_RESOLVE_ALL');

    it('a required param of a multi-only token is one NEO_MULTI_REQUIRES_RESOLVE_ALL at the token property, local and inherited', () => {
      // One and two contributions: the same single error, on the `token` property of the consumer.
      for (const contributions of [
        `{ token: useInterface<IPlugin>(), provider: P1, multi: true },`,
        `{ token: useInterface<IPlugin>(), provider: P1, multi: true },
         { token: useInterface<IPlugin>(), provider: P2, multi: true },`,
      ]) {
        const errors = multiErrors(`${HEAD}
          export const c = defineBuilderConfig({ injections: [ ${contributions} { token: One } ] });`);
        expect(errors).toHaveLength(1);
        const [error] = errors;
        expect(error.type).toBe('unsupported');
        expect(error.containerId).toBeUndefined();
        expect(spanTextOf(error)).toBe('token: One');
        expect(error.context?.reason).toBe('multi-only-parameter');
        expect(error.context?.tokenText).toContain('IPlugin');
        expect(error.context?.chain).toEqual(['One', 'IPlugin']);
        for (const text of ["'One'", "'p'", "'IPlugin'", 'resolveAll', 'single provider']) {
          expect(error.message).toContain(text);
        }
      }

      // Zero contribution is the plain missing provider (control): no multi error.
      const zero = new Analyzer(createProgram('test.ts', `${HEAD}
        export const c = defineBuilderConfig({ injections: [ { token: One } ] });`), analysisContext()).extractForFile('test.ts').errors;
      expect(zero.filter((error) => error.code === 'NEO_MULTI_REQUIRES_RESOLVE_ALL')).toHaveLength(0);
      expect(zero.filter((error) => error.code === 'NEO_MISSING_PROVIDER')).toHaveLength(1);

      // Two required parameters of the token: two errors, same position.
      const twoParams = multiErrors(`${HEAD}
        class Two { constructor(public a: IPlugin, public b: IPlugin) {} }
        export const c = defineBuilderConfig({ injections: [
          { token: useInterface<IPlugin>(), provider: P1, multi: true },
          { token: Two },
        ] });`);
      expect(twoParams).toHaveLength(2);
      expect(twoParams[0].message).toContain("'a'");
      expect(twoParams[1].message).toContain("'b'");
      expect(twoParams[1].origin).toEqual(twoParams[0].origin);

      // Inherited through `extends`: two containers on one partial, one error each.
      const inherited = multiErrors(`${HEAD}
        const partial = definePartialConfig({ injections: [
          { token: useInterface<IPlugin>(), provider: P1, multi: true },
        ] });
        export const a = defineBuilderConfig({ extends: [partial], injections: [ { token: One } ] });
        export const b = defineBuilderConfig({ extends: [partial], injections: [ { token: One } ] });`);
      expect(inherited).toHaveLength(2);
      expect(inherited.map((error) => spanTextOf(error))).toEqual(['token: One', 'token: One']);
      expect(inherited[0].origin.start).not.toBe(inherited[1].origin.start);
    });

    it('a mixed token keeps its one mixed error in both orders, beside a multi-only consumer that gets the new code', () => {
      const mixedText = "registered both with and without 'multi: true'";
      const single = `{ token: useInterface<IPlugin>(), provider: P2 },`;
      const multi = `{ token: useInterface<IPlugin>(), provider: P1, multi: true },`;
      // `One` takes IPlugin, the mixed token: the mixed error stays alone, and no multi error is added on `One`.
      // The mixed error sits on the second registration of the token, whatever the order.
      for (const [order, second] of [[`${single} ${multi}`, multi], [`${multi} ${single}`, single]] as const) {
        const errors = new Analyzer(createProgram('test.ts', `${HEAD}
          export const c = defineBuilderConfig({ injections: [ ${order} { token: One } ] });`), analysisContext())
          .extractForFile('test.ts').errors;
        expect(errors.map((error) => error.message).filter((message) => message.includes(mixedText))).toHaveLength(1);
        expect(errors).toHaveLength(1);
        expect(errors[0].type).toBe('duplicate');
        expect(errors[0].code).toBeUndefined();
        expect(spanTextOf(errors[0])).toBe(second.replace(/,$/, ''));
      }
      // Control: the same consumer on a multi-only token (no single registration) gets the new code.
      const only = multiErrors(`${HEAD}
        export const c = defineBuilderConfig({ injections: [ ${multi} { token: One } ] });`);
      expect(only).toHaveLength(1);
    });

    /** The build path on the same source: `Analyzer.extract()` then `GraphValidator`. */
    const graphErrors = (source: string) =>
      new GraphValidator().validateAll(new Analyzer(createProgram('test.ts', source), analysisContext()).extract()).errors
        .filter((error) => (error.code as string | undefined) === 'NEO_MULTI_REQUIRES_RESOLVE_ALL');
    const shown = (errors: ReadonlyArray<{ message: string; origin?: { start: number } }>) =>
      errors.map((error) => `${error.origin?.start} ${error.message}`).sort();

    it('names the class of a consumer registered under an interface token, on both paths', () => {
      const source = `${HEAD}
        interface IOne { p: IPlugin }
        interface IHook { fire(): void; }
        class H implements IHook { constructor(public p: IPlugin) {} fire() {} }
        class OneImpl implements IOne { constructor(public p: IPlugin) {} }
        export const c = defineBuilderConfig({ injections: [
          { token: useInterface<IPlugin>(), provider: P1, multi: true },
          { token: useInterface<IOne>(), provider: OneImpl },
          { token: useInterface<IHook>(), provider: H, multi: true },
        ] });`;
      const analyzer = multiErrors(source);
      expect(analyzer).toHaveLength(2);
      const messages = analyzer.map((error) => error.message).join('\n');
      expect(messages).toContain("of 'OneImpl'");
      expect(messages).toContain("of 'H'");
      expect(messages).not.toContain('useInterface');
      expect(analyzer.map((error) => error.context?.chain?.[0]).sort()).toEqual(['H', 'OneImpl']);
      expect(shown(graphErrors(source))).toEqual(shown(analyzer));
    });

    it('a consumer in a partial whose expects the builder gives as a multi token is refused on both paths', () => {
      const source = `${HEAD}
        const partial = definePartialConfig({
          expects: [useInterface<IPlugin>()],
          injections: [ { token: One } ],
        });
        export const c = defineBuilderConfig({ extends: [partial], injections: [
          { token: useInterface<IPlugin>(), provider: P1, multi: true },
        ] });`;
      const analyzer = multiErrors(source);
      expect(analyzer).toHaveLength(1);
      expect(spanTextOf(analyzer[0])).toBe('token: One');
      expect(shown(graphErrors(source))).toEqual(shown(analyzer));
    });

    it('a multi token the parent container provides too is not refused, on both paths', () => {
      const source = `${HEAD}
        export const parent = defineBuilderConfig({ name: 'Parent', injections: [
          { token: useInterface<IPlugin>(), provider: P1, multi: true },
        ] });
        export const child = defineBuilderConfig({ name: 'Child', useContainer: parent, injections: [
          { token: useInterface<IPlugin>(), provider: P2, multi: true },
          { token: One },
        ] });`;
      expect(multiErrors(source)).toEqual([]);
      expect(graphErrors(source)).toEqual([]);
    });

    it('a factory that lists the multi token, with { all } or without, and a partial expects are not refused, on both paths', () => {
      const source = `${HEAD}
        class Report {}
        const partial = definePartialConfig({ expects: [useInterface<IPlugin>()], injections: [] });
        export const c = defineBuilderConfig({ extends: [partial], injections: [
          { token: useInterface<IPlugin>(), provider: P1, multi: true },
          { token: Report, useFactory: true, dependencies: [useInterface<IPlugin>()], provider: () => new Report() },
          { token: useInterface<{ all: number }>(), useFactory: true, dependencies: [{ all: useInterface<IPlugin>() }], provider: () => ({ all: 1 }) },
        ] });`;
      expect(multiErrors(source)).toEqual([]);
      expect(graphErrors(source)).toEqual([]);
    });
  });
});
