import { describe, it, expect } from 'vitest';
import * as ts from 'typescript';
import { Analyzer } from '../../src/analyzer';
import { analysisContext } from '../helpers/analysisContext';

describe('Type Validation', () => {
  it('should throw TypeMismatchError when provider does not implement token interface', () => {
    const code = `
      import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';

      interface ILogger {
        log(message: string): void;
      }

      interface IRepository {
        save(data: any): void;
      }

      class ConsoleLogger implements ILogger {
        log(message: string): void {
          console.log(message);
        }
      }

      export const container = defineBuilderConfig({
        injections: [
          { token: useInterface<IRepository>(), provider: ConsoleLogger }
        ]
      });
    `;

    const sourceFile = ts.createSourceFile('test.ts', code, ts.ScriptTarget.Latest, true);
    const program = ts.createProgram({
      rootNames: ['test.ts'],
      options: {},
      host: {
        ...ts.createCompilerHost({}),
        getSourceFile: (name) => name === 'test.ts' ? sourceFile : undefined,
        writeFile: () => {},
        getDefaultLibFileName: () => 'lib.d.ts',
        getCurrentDirectory: () => '/',
        getCanonicalFileName: (f) => f,
        useCaseSensitiveFileNames: () => true,
        getNewLine: () => '\n',
        fileExists: (f) => f === 'test.ts',
        readFile: (f) => f === 'test.ts' ? code : undefined,
      },
    });

    const analyzer = new Analyzer(program, analysisContext());

    const graph = analyzer.extract();

    // Check that errors were collected
    expect(graph.errors).toBeDefined();
    expect(graph.errors!.length).toBeGreaterThan(0);

    const typeError = graph.errors!.find(e => e.type === 'type-mismatch');
    expect(typeError).toBeDefined();
    expect(typeError!.message).toContain('Type mismatch');
    expect(typeError!.message).toContain('ConsoleLogger');
    expect(typeError!.message).toContain('IRepository');
    expect(typeError!.node).toBeDefined();
    expect(typeError!.sourceFile).toBeDefined();
  });

  it('should not throw when provider correctly implements token interface', () => {
    const code = `
      import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';

      interface ILogger {
        log(message: string): void;
      }

      class ConsoleLogger implements ILogger {
        log(message: string): void {
          console.log(message);
        }
      }

      export const container = defineBuilderConfig({
        injections: [
          { token: useInterface<ILogger>(), provider: ConsoleLogger }
        ]
      });
    `;

    const sourceFile = ts.createSourceFile('test.ts', code, ts.ScriptTarget.Latest, true);
    const program = ts.createProgram({
      rootNames: ['test.ts'],
      options: {},
      host: {
        ...ts.createCompilerHost({}),
        getSourceFile: (name) => name === 'test.ts' ? sourceFile : undefined,
        writeFile: () => {},
        getDefaultLibFileName: () => 'lib.d.ts',
        getCurrentDirectory: () => '/',
        getCanonicalFileName: (f) => f,
        useCaseSensitiveFileNames: () => true,
        getNewLine: () => '\n',
        fileExists: (f) => f === 'test.ts',
        readFile: (f) => f === 'test.ts' ? code : undefined,
      },
    });

    const analyzer = new Analyzer(program, analysisContext());

    const graph = analyzer.extract();

    // Should not have type errors
    const typeErrors = graph.errors?.filter(e => e.type === 'type-mismatch') || [];
    expect(typeErrors.length).toBe(0);
  });

  it('should throw TypeMismatchError when provider has incompatible methods', () => {
    const code = `
      import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';

      interface IUserRepository {
        findById(id: string): Promise<User>;
        save(user: User): Promise<void>;
      }

      interface User {
        id: string;
        name: string;
      }

      class ProductRepository {
        findById(id: number): Promise<any> {
          return Promise.resolve({});
        }
      }

      export const container = defineBuilderConfig({
        injections: [
          { token: useInterface<IUserRepository>(), provider: ProductRepository }
        ]
      });
    `;

    const sourceFile = ts.createSourceFile('test.ts', code, ts.ScriptTarget.Latest, true);
    const program = ts.createProgram({
      rootNames: ['test.ts'],
      options: {},
      host: {
        ...ts.createCompilerHost({}),
        getSourceFile: (name) => name === 'test.ts' ? sourceFile : undefined,
        writeFile: () => {},
        getDefaultLibFileName: () => 'lib.d.ts',
        getCurrentDirectory: () => '/',
        getCanonicalFileName: (f) => f,
        useCaseSensitiveFileNames: () => true,
        getNewLine: () => '\n',
        fileExists: (f) => f === 'test.ts',
        readFile: (f) => f === 'test.ts' ? code : undefined,
      },
    });

    const analyzer = new Analyzer(program, analysisContext());

    const graph = analyzer.extract();

    // Check that errors were collected
    expect(graph.errors).toBeDefined();
    expect(graph.errors!.length).toBeGreaterThan(0);

    const typeError = graph.errors!.find(e => e.type === 'type-mismatch');
    expect(typeError).toBeDefined();
    expect(typeError!.message).toContain('Type mismatch');
  });
});

function contract(className: string): string {
  return `Type mismatch: '${className}' is abstract and cannot be instantiated. Add a concrete provider, or a factory.`;
}

function programOf(files: Map<string, string>): ts.Program {
  const compilerHost = ts.createCompilerHost({});
  const originalGetSourceFile = compilerHost.getSourceFile;
  const originalFileExists = compilerHost.fileExists;

  compilerHost.getSourceFile = (name, languageVersion) => {
    const text = files.get(name);
    if (text !== undefined) return ts.createSourceFile(name, text, languageVersion, true);
    return originalGetSourceFile(name, languageVersion);
  };
  compilerHost.fileExists = (name) => files.has(name) || originalFileExists(name);
  compilerHost.resolveModuleNames = (moduleNames) => {
    return moduleNames.map((moduleName) => {
      if (!moduleName.startsWith('./')) return undefined;
      const resolvedFileName = `${moduleName.replace(/^\.\//, '')}.ts`;
      if (!files.has(resolvedFileName)) return undefined;
      return {
        resolvedFileName,
        isExternalLibraryImport: false,
        extension: ts.Extension.Ts,
      };
    });
  };

  return ts.createProgram([...files.keys()], {
    moduleResolution: ts.ModuleResolutionKind.NodeJs,
  }, compilerHost);
}

function errorsOf(files: Map<string, string>): ReturnType<Analyzer['extractAllErrors']> {
  return new Analyzer(programOf(files), analysisContext()).extractAllErrors();
}

describe('abstract class the container would instantiate', () => {
  it('abstract token alone is a type-mismatch naming the class', () => {
    const fixture = 'alone.ts';
    const errors = errorsOf(new Map([[fixture, `
      import { defineBuilderConfig } from '@djodjonx/neosyringe';
      abstract class Base { abstract go(): string }
      export const container = defineBuilderConfig({
        injections: [{ token: Base }],
      });
    `]]));
    expect(errors).toHaveLength(1);
    expect(errors[0]?.type).toBe('type-mismatch');
    expect(errors[0]?.message).toBe(contract('Base'));
    expect(errors[0]?.sourceFile.fileName.replace(/\\/g, '/')).toBe(fixture);
  });

  it('zero registrations give no error', () => {
    const errors = errorsOf(new Map([['empty.ts', `
      import { defineBuilderConfig } from '@djodjonx/neosyringe';
      export const container = defineBuilderConfig({
        injections: [],
      });
    `]]));
    expect(errors).toHaveLength(0);
  });

  it('abstract provider for an interface token names AbstractRunner', () => {
    const errors = errorsOf(new Map([['interface.ts', `
      import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
      interface IRunner { go(): string }
      abstract class AbstractRunner implements IRunner { abstract go(): string }
      export const container = defineBuilderConfig({
        injections: [{ token: useInterface<IRunner>(), provider: AbstractRunner }],
      });
    `]]));
    expect(errors).toHaveLength(1);
    expect(errors[0]?.message).toBe(contract('AbstractRunner'));
  });

  it('a multi pair of abstract providers gives two errors', () => {
    const errors = errorsOf(new Map([['multi.ts', `
      import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
      interface IRunner { go(): string }
      abstract class AbstractA implements IRunner { abstract go(): string }
      abstract class AbstractB implements IRunner { abstract go(): string }
      export const container = defineBuilderConfig({
        injections: [
          { token: useInterface<IRunner>(), provider: AbstractA, multi: true },
          { token: useInterface<IRunner>(), provider: AbstractB, multi: true },
        ],
      });
    `]]));
    const mismatches = errors.filter((error) => error.type === 'type-mismatch');
    expect(mismatches.map((error) => error.message).sort()).toEqual(
      [contract('AbstractA'), contract('AbstractB')].sort(),
    );
  });

  it('abstract token with a concrete provider, a factory or an alias is valid', () => {
    const errors = errorsOf(new Map([['valid.ts', `
      import { defineBuilderConfig } from '@djodjonx/neosyringe';
      abstract class Base { abstract go(): string }
      class Impl extends Base { go() { return 'ok' } }
      export const concrete = defineBuilderConfig({
        injections: [{ token: Base, provider: Impl }],
      });
      export const factory = defineBuilderConfig({
        injections: [{ token: Base, provider: () => new Impl(), useFactory: true, dependencies: [] }],
      });
      export const alias = defineBuilderConfig({
        injections: [
          { token: Impl },
          { token: Base, useExisting: Impl },
        ],
      });
    `]]));
    expect(errors.filter((error) => error.message.includes('is abstract'))).toHaveLength(0);
  });

  it("an abstract provider in a partial is reported once, in the partial's file", () => {
    const partial = 'partial.ts';
    const errors = errorsOf(new Map([
      [partial, `
        import { definePartialConfig } from '@djodjonx/neosyringe';
        abstract class Base { abstract go(): string }
        export const partial = definePartialConfig({
          injections: [{ token: Base }],
        });
      `],
      ['main.ts', `
        import { defineBuilderConfig } from '@djodjonx/neosyringe';
        import { partial } from './partial';
        export const first = defineBuilderConfig({
          name: 'First',
          extends: [partial],
          injections: [],
        });
        export const second = defineBuilderConfig({
          name: 'Second',
          extends: [partial],
          injections: [],
        });
      `],
    ]));
    const matches = errors.filter((error) => error.message === contract('Base'));
    expect(matches).toHaveLength(1);
    expect(matches[0]?.sourceFile.fileName.replace(/\\/g, '/')).toBe(partial);
  });
});
