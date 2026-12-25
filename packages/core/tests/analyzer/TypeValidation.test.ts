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
    expect(typeError!.origin.file).toBeDefined();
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
    expect(errors[0].origin.file.replace(/\\/g, '/')).toBe(fixture);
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
    expect(matches[0].origin.file.replace(/\\/g, '/')).toBe(partial);
  });
});

const NEO_IMPORT = "import { defineBuilderConfig, definePartialConfig } from '@djodjonx/neosyringe';";

function mismatch(provider: string, token: string): string {
  return `Type mismatch: Provider '${provider}' is not assignable to token type '${token}'.`;
}

type Found = [type: string, message: string, file: string, line: number];

/**
 * The errors of `file` from `extractForFile` and from `extract`, each with the 0-based line it sits on. One analyzer per
 * path, over one program: building a program per read is what makes a test of this file slow.
 */
function bothPaths(program: ts.Program, file: string): { forFile: Found[]; extract: Found[] } {
  const analyzer = (): Analyzer => new Analyzer(program, analysisContext());
  const found = (errors: ReturnType<Analyzer['extractAllErrors']>): Found[] =>
    errors.map((error): Found => [error.type, error.message, error.origin.file.replace(/\\/g, '/'), error.line]).sort();
  return { forFile: found(analyzer().extractForFile(file).errors), extract: found(analyzer().extract().errors ?? []) };
}

/** The 0-based line of `text` that holds `part`. */
function lineOf(text: string, part: string): number {
  const line = text.split('\n').findIndex((entry) => entry.includes(part));
  if (line < 0) throw new Error(`no line holds ${part}`);
  return line;
}

/** Both paths report exactly the registrations of `refused`, each at its registration object. */
function expectRefused(text: string, refused: ReadonlyArray<readonly [registration: string, provider: string, token: string]>): void {
  const found = bothPaths(programOf(new Map([['shape.ts', text]])), 'shape.ts');
  const expected = refused
    .map(([registration, provider, token]): Found => ['type-mismatch', mismatch(provider, token), 'shape.ts', lineOf(text, registration)])
    .sort();
  expect(found).toEqual({ forFile: expected, extract: expected });
}

describe('shape of an abstract class token', () => {
  it('refuses a missing method of an abstract token', () => {
    expectRefused(`${NEO_IMPORT}
      abstract class Port { abstract go(): string; abstract stop(): void }
      class Half { go() { return 'ok' } }
      export const container = defineBuilderConfig({
        injections: [
          { token: Port, provider: Half },
        ],
      });
    `, [['{ token: Port, provider: Half }', 'Half', 'Port']]);
  });

  it('refuses an abstract token in multi and partial', () => {
    const port = 'export abstract class Port { abstract go(): string }';
    const partial = `${NEO_IMPORT}
      import { Port } from './port';
      export class Lost { run() { return 'no' } }
      export const partial = definePartialConfig({
        injections: [{ token: Port, provider: Lost }],
      });
    `;
    const main = `${NEO_IMPORT}
      import { Port } from './port';
      import { partial } from './partial';
      export const first = defineBuilderConfig({ name: 'First', extends: [partial], injections: [] });
      export const second = defineBuilderConfig({ name: 'Second', extends: [partial], injections: [] });
    `;
    const files = new Map([['port.ts', port], ['partial.ts', partial], ['main.ts', main]]);
    const inPartial: Found = ['type-mismatch', mismatch('Lost', 'Port'), 'partial.ts', lineOf(partial, '{ token: Port, provider: Lost }')];
    const program = programOf(files);
    const reported = new Analyzer(program, analysisContext())
      .extractAllErrors()
      .map((error): Found => [error.type, error.message, error.origin.file.replace(/\\/g, '/'), error.line]);
    expect(reported).toEqual([inPartial]);
    expect(bothPaths(program, 'partial.ts').forFile).toEqual([inPartial]);
    // `extract` reads the two builders as one graph: the second registration of the partial is also a duplicate.
    const graphErrors = bothPaths(program, 'main.ts').extract.filter(([type]) => type !== 'duplicate');
    expect(graphErrors.length).toBeGreaterThan(0);
    for (const error of graphErrors) expect(error).toEqual(inPartial);

    expectRefused(`${NEO_IMPORT}
      abstract class Port { abstract go(): string }
      class Good { go() { return 'ok' } }
      class Lost { run() { return 'no' } }
      export const container = defineBuilderConfig({
        injections: [
          { token: Port, provider: Good, multi: true },
          { token: Port, provider: Lost, multi: true },
        ],
      });
    `, [['provider: Lost', 'Lost', 'Port']]);
  });

  it('accepts the shape of an abstract token', () => {
    expectRefused(`${NEO_IMPORT}
      abstract class Port { abstract go(): string }
      class Extends extends Port { go() { return 'ok' } }
      abstract class Unrelated { abstract go(): string }
      class Alike { go() { return 'ok' } }
      abstract class Guarded { protected n = 1; private k = 2; abstract go(): string; use() { return this.n + this.k; } }
      class Child extends Guarded { go() { return 'ok' } }
      abstract class Wrong { abstract go(): string }
      class Number_ { go() { return 1 } }
      export const extending = defineBuilderConfig({ name: 'a', injections: [{ token: Port, provider: Extends }] });
      export const alike = defineBuilderConfig({ name: 'b', injections: [{ token: Unrelated, provider: Alike }] });
      export const child = defineBuilderConfig({ name: 'c', injections: [{ token: Guarded, provider: Child }] });
      export const wrong = defineBuilderConfig({ name: 'd', injections: [{ token: Wrong, provider: Number_ }] });
    `, [['token: Wrong', 'Number_', 'Wrong']]);
  });

  it('accepts generic token and provider', () => {
    expectRefused(`${NEO_IMPORT}
      interface User { id: string }
      abstract class Repo<T> { abstract get(): T }
      class UserRepo extends Repo<User> { get(): User { return { id: '1' } } }
      abstract class Port { abstract go(): string }
      abstract class Other { abstract go(): string }
      class Generic<T extends string> { go(): T { return '' as T } }
      class Lost { run() { return 'no' } }
      export const token = defineBuilderConfig({ name: 'a', injections: [{ token: Repo, provider: UserRepo }] });
      export const provider = defineBuilderConfig({ name: 'b', injections: [{ token: Port, provider: Generic }] });
      export const wrong = defineBuilderConfig({ name: 'c', injections: [{ token: Other, provider: Lost }] });
    `, [['name: \'c\'', 'Lost', 'Other']]);
  });

  it('skips concrete tokens and factories', () => {
    expectRefused(`${NEO_IMPORT}
      class Concrete { go() { return 'ok' } }
      abstract class Port { abstract go(): string }
      abstract class Other { abstract go(): string }
      class Lost { run() { return 'no' } }
      export const concrete = defineBuilderConfig({ name: 'a', injections: [{ token: Concrete, provider: Lost }] });
      export const factory = defineBuilderConfig({
        name: 'b',
        injections: [{ token: Port, provider: () => new Lost(), useFactory: true, dependencies: [] }],
      });
      export const wrong = defineBuilderConfig({ name: 'c', injections: [{ token: Other, provider: Lost }] });
      // A value of an abstract class is not the class: it is no abstract class token.
      abstract class Held { abstract go(): string }
      declare const held: Held;
      export const value = defineBuilderConfig({ name: 'd', injections: [{ token: held, provider: Lost }] });
    `, [['name: \'c\'', 'Lost', 'Other']]);
  });

  it('checks a class expression provider of an abstract token', () => {
    expectRefused(`${NEO_IMPORT}
      abstract class Port { abstract go(): string }
      abstract class Other { abstract go(): string }
      const Expr = class { run() { return 1 } };
      const Good = class { go() { return 'ok' } };
      export const wrong = defineBuilderConfig({ name: 'a', injections: [{ token: Port, provider: Expr }] });
      export const right = defineBuilderConfig({ name: 'b', injections: [{ token: Other, provider: Good }] });
    `, [["name: 'a'", 'Expr', 'Port']]);
  });

  it('skips a class made by a generic function', () => {
    expectRefused(`${NEO_IMPORT}
      abstract class Port { abstract go(): string }
      abstract class Other { abstract go(): string }
      function asExpression<T>(value: T) { return class { go(): T { return value } }; }
      function asDeclaration<T>(value: T) { class Local { go(): T { return value } } return Local; }
      const Made = asExpression('ok');
      const Declared = asDeclaration('ok');
      export const a = defineBuilderConfig({ name: 'a', injections: [{ token: Port, provider: Made }] });
      export const b = defineBuilderConfig({ name: 'b', injections: [{ token: Other, provider: Declared }] });
    `, []);
  });

  it('compares public names on non-public members', () => {
    expectRefused(`${NEO_IMPORT}
      abstract class Root { private secret = 1; reveal() { return this.secret; } }
      abstract class Inherits extends Root { abstract go(): string; hint?(): void }
      abstract class Parameter { constructor(protected readonly seed: number) {} abstract go(): string }
      abstract class Hashed { #secret = 1; abstract go(): string; use() { return this.#secret; } }
      abstract class InheritsToo extends Inherits {}
      abstract class ParameterToo extends Parameter {}
      abstract class HashedToo extends Hashed {}
      class InheritsAlike { go() { return 1 } reveal() { return 1 } }
      class InheritsShort { go() { return 'ok' } }
      class ParameterAlike { go() { return 'ok' } }
      class ParameterShort { run() { return 'ok' } }
      class HashedAlike { go() { return 'ok' } use() { return 1 } }
      class HashedShort { go() { return 'ok' } }
      export const a = defineBuilderConfig({ name: 'a', injections: [{ token: Inherits, provider: InheritsAlike }] });
      export const b = defineBuilderConfig({ name: 'b', injections: [{ token: InheritsToo, provider: InheritsShort }] });
      export const c = defineBuilderConfig({ name: 'c', injections: [{ token: Parameter, provider: ParameterAlike }] });
      export const d = defineBuilderConfig({ name: 'd', injections: [{ token: ParameterToo, provider: ParameterShort }] });
      export const e = defineBuilderConfig({ name: 'e', injections: [{ token: Hashed, provider: HashedAlike }] });
      export const f = defineBuilderConfig({ name: 'f', injections: [{ token: HashedToo, provider: HashedShort }] });
    `, [
      ["name: 'b'", 'InheritsShort', 'InheritsToo'],
      ["name: 'd'", 'ParameterShort', 'ParameterToo'],
      ["name: 'f'", 'HashedShort', 'HashedToo'],
    ]);
  });
});
