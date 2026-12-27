import { classRef } from '../helpers/classReference';
import { describe, it, expect } from 'vitest';
import * as ts from 'typescript';
import { Analyzer } from '../../src/analyzer/index';
import { GraphValidator } from '../../src/generator/GraphValidator';
import { Generator } from '../../src/generator/Generator';
import { analysisContext } from '../helpers/analysisContext';
import { captureRoot, memoryProgram } from '../helpers/memoryModules';

/**
 * Regression tests for: a constructor dependency satisfied by a `useContainer`
 * parent (or `declareContainerTokens` legacy) container passed the validator
 * (GraphValidator saw the token in parentProvidedTokens) but FactoryEmitter had
 * no branch for parent-provided tokens and silently emitted `undefined` as the
 * constructor argument — a silent runtime wiring bug with no build error.
 */
describe('FactoryEmitter — parent/legacy container wiring', () => {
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

  it('wires an interface-token dependency satisfied by a useContainer parent via this.resolve(), not undefined', () => {
    const fileName = 'parent-wiring.ts';
    const fileContent = `
      import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
      function defineBuilderConfig(config: any) { return config; }
      function useInterface<T>(): any { return null; }

      interface ILogger { log(msg: string): void; }
      class ConsoleLogger implements ILogger { log(msg: string) { console.log(msg); } }

      const sharedKernel = defineBuilderConfig({
        injections: [
          { token: useInterface<ILogger>(), provider: ConsoleLogger }
        ]
      });

      class UserService {
        constructor(private logger: ILogger) {}
      }

      export const childContainer = defineBuilderConfig({
        useContainer: sharedKernel,
        injections: [
          { token: UserService }
        ]
      });
    `;

    const program = createProgram(fileName, fileContent);
    const analyzer = new Analyzer(program, analysisContext());
    const graph = analyzer.extract();

    new GraphValidator().validate(graph); // must not throw

    const code = new Generator(graph, { directSymbolNames: true, debugHelpers: true, testOverrides: false, emitter: 'reference' }).generate();

    expect(code).not.toContain('new UserService(undefined)');
    expect(code).toMatch(/this\._neoCtorArg<ConstructorParameters<typeof UserService>\[0\]>\("ILogger_[a-f0-9]+"\)/);
    expect(code).toContain('if ((__neoBuilt as unknown) === __neoArg0) this._neoBorrow(__neoBuilt);');
  });

  it('declared class import', () => {
    const program = memoryProgram(new Map([
      [captureRoot('auth.ts'), 'export class AuthService { validate() { return true; } }\n'],
      [captureRoot('app.ts'), `
        import { defineBuilderConfig, declareContainerTokens } from '@djodjonx/neosyringe';
        import { type AuthService } from './auth';

        class Local { one = 1; }
        const legacy = declareContainerTokens<{ AuthService: AuthService; Local: Local }>({});

        class UserService {
          constructor(private auth: AuthService, private local: Local) {}
        }

        export const app = defineBuilderConfig({
          useContainer: legacy,
          injections: [
            { token: UserService }
          ]
        });
      `],
    ]));
    // The graph of one file knows that file, as in a build: imports are relative to it, and its classes read by name.
    const [graph] = new Analyzer(program, analysisContext({ root: captureRoot('') })).extractAll();
    if (!graph) throw new Error('no container');

    new GraphValidator().validate(graph);

    const code = new Generator(graph, { directSymbolNames: true, debugHelpers: false, testOverrides: false, emitter: 'reference' }).generate();

    // The old container gets the class itself: its own file is imported, the container file's class is read by name.
    expect(code).toMatch(/import \* as __neo_Import_\d+ from '\.\/auth';/);
    expect(code).toMatch(/this\._neoCtorArg<ConstructorParameters<typeof UserService>\[0\]>\(__neo_Import_\d+\.AuthService\)/);
    expect(code).toMatch(/this\._neoCtorArg<ConstructorParameters<typeof UserService>\[1\]>\(Local\)/);
    // The interface keys of the two classes are in the list of second keys, and in no read of the old container.
    expect(code).not.toMatch(/_neoCtorArg[^;]*"(AuthService|Local)_[a-f0-9]+"/);
    expect(code).toContain('=== __neoArg1) this._neoBorrow(__neoBuilt);');
  });

  it('wires a bare class token from the parent via this.resolve(<the class>), not undefined', () => {
    const fileName = 'parent-class-token.ts';
    const fileContent = `
      import { defineBuilderConfig } from '@djodjonx/neosyringe';
      function defineBuilderConfig(config: any) { return config; }

      class SharedRepo { find() { return null; } }

      const sharedKernel = defineBuilderConfig({
        injections: [
          { token: SharedRepo }
        ]
      });

      class UserService {
        constructor(private repo: SharedRepo) {}
      }

      export const childContainer = defineBuilderConfig({
        useContainer: sharedKernel,
        injections: [
          { token: UserService }
        ]
      });
    `;

    const program = createProgram(fileName, fileContent);
    const analyzer = new Analyzer(program, analysisContext());
    const graph = analyzer.extract();

    new GraphValidator().validate(graph); // must not throw

    const code = new Generator(graph, { directSymbolNames: true, debugHelpers: true, testOverrides: false, emitter: 'reference' }).generate();

    expect(code).not.toContain('new UserService(undefined)');
    // Referenced via an explicit namespace import (not a bare "SharedRepo" identifier —
    // the child never itself imports it, only the parent's registration did), and the
    // same class reference the parent's own resolveLocal() compares by identity.
    expect(code).toMatch(/this\._neoCtorArg<ConstructorParameters<typeof UserService>\[0\]>\(__neo_Import_\d+\.SharedRepo\)/);
    expect(code).toContain('if ((__neoBuilt as unknown) === __neoArg0) this._neoBorrow(__neoBuilt);');
    expect(code).toMatch(/import \* as __neo_Import_\d+ from '.*parent-class-token';/);
  });

  it('throws a clear build error only when even the symbol cannot be captured (defensive fallback)', () => {
    // This documents the remaining safety net in FactoryEmitter.resolveConstructorArgs:
    // if a token is in parentProvidedTokens but neither parentResolvableTokens (interface)
    // nor parentClassTokenSymbols (class with a capturable symbol) has it, codegen must
    // fail loudly rather than silently emit `undefined`. Exercised directly since normal
    // registration parsing always captures a symbol for a bare class token today.
    const graph = {
      containerId: 'Test',
      nodes: new Map([
        ['UserService', {
          service: {
            tokenId: 'UserService',
            implementationClass: classRef('UserService', '/src/user.ts'),
            type: 'autowire' as const,
            lifecycle: 'singleton' as const,
          },
          dependencies: ['SharedRepo'],
        }],
      ]),
      roots: ['UserService'],
      parentProvidedTokens: new Set(['SharedRepo']),
      // Deliberately no parentResolvableTokens / parentClassTokenSymbols entry for SharedRepo.
    };

    expect(() => new Generator(graph, { directSymbolNames: true }).generate()).toThrow(/Cannot wire dependency 'SharedRepo'/);
  });

  it('P7 a parent-provided factory dependency is emitted as its runtime key', () => {
    const fileName = 'parent-factory-keys.ts';
    const fileContent = `
      import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
      function defineBuilderConfig(config: any) { return config; }
      function useInterface<T>(): any { return null; }

      interface ILogger { log(msg: string): string; }
      class ConsoleLogger implements ILogger { log(msg: string) { return msg; } }
      class SharedRepo { find() { return 'repo'; } }
      interface IThing { n: string }

      const sharedKernel = defineBuilderConfig({
        injections: [
          { token: useInterface<ILogger>(), provider: ConsoleLogger },
          { token: SharedRepo },
        ]
      });

      export const childContainer = defineBuilderConfig({
        useContainer: sharedKernel,
        optimization: { mode: 'closed', roots: [useInterface<IThing>()] },
        injections: [
          {
            token: useInterface<IThing>(),
            useFactory: true,
            dependencies: [useInterface<ILogger>(), SharedRepo],
            provider: (ctx) => ({ n: ctx.resolve(useInterface<ILogger>()).log(ctx.resolve(SharedRepo).find()) }),
          }
        ]
      });
    `;

    const program = createProgram(fileName, fileContent);
    const analyzer = new Analyzer(program, analysisContext());
    const graph = analyzer.extract();
    const code = new Generator(graph, { directSymbolNames: true, debugHelpers: true, testOverrides: false, emitter: 'reference' }).generate();

    expect(code).toMatch(/\["ILogger_[a-f0-9]+", "simple"\]/);
    expect(code).toMatch(/_resolveInternal\("ILogger_[a-f0-9]+"\)/);
    expect(code).toMatch(/\[__neo_Import_\d+\.SharedRepo, "simple"\]/);
    expect(code).toMatch(/_resolveInternal\(__neo_Import_\d+\.SharedRepo\)/);
  });
});
