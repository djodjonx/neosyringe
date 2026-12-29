import { describe, it, expect } from 'vitest';
import * as ts from 'typescript';
import { Analyzer, UnsupportedContainerShapeError } from '../../src/analyzer/index';
import { analysisContext } from '../helpers/analysisContext';

/**
 * Regression tests for: a `defineBuilderConfig(...)` call whose position can't
 * be statically determined (e.g. a bare `return defineBuilderConfig({...})`
 * with no intermediate variable) used to be silently skipped — no graph, no
 * error, no generated container. The `defineBuilderConfig(...)` call shipped
 * untransformed, breaking at runtime with zero indication the build plugin
 * ever saw it. Both extract() and extractAll() must now fail loudly instead.
 */
describe('Analyzer — unsupported defineBuilderConfig() shapes', () => {
  const FILE = 'unsupported-shape.ts';

  function makeProgram(code: string) {
    // The smallest lib: parsing the default one, DOM included, was most of the cost of a program here.
    const options: ts.CompilerOptions = { lib: ['lib.es5.d.ts'] };
    const host = ts.createCompilerHost(options);
    const orig = host.getSourceFile;
    host.getSourceFile = (name, version) =>
      name === FILE ? ts.createSourceFile(FILE, code, version) : orig(name, version);
    return ts.createProgram([FILE], options, host);
  }

  const BARE_RETURN_CODE = `
    import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
    function defineBuilderConfig(c: any): any { return c; }
    function useInterface<T>(): any { return null; }
    interface ILogger { log(msg: string): void; }
    class ConsoleLogger implements ILogger { log(msg: string) {} }

    export function buildContainer() {
      return defineBuilderConfig({
        injections: [
          { token: useInterface<ILogger>(), provider: ConsoleLogger },
        ],
      });
    }
  `;

  it('three argument constructor', () => {
    const sourceFile = ts.createSourceFile('x.ts', 'const a = 1;\n  foo(a);\n', ts.ScriptTarget.Latest, true);
    const statement = sourceFile.statements[1];
    if (statement === undefined) throw new Error('x.ts holds two statements');
    const error = new UnsupportedContainerShapeError('message', statement, sourceFile);
    expect(error).toBeInstanceOf(UnsupportedContainerShapeError);
    const { fileName, line, character, endOffset } = error;
    expect({ fileName, line, character, endOffset }).toEqual({ fileName: 'x.ts', line: 1, character: 2, endOffset: 22 });
  });

  it('extractAll() throws UnsupportedContainerShapeError for a bare return', () => {
    const analyzer = new Analyzer(makeProgram(BARE_RETURN_CODE), analysisContext());
    expect(() => analyzer.extractAll()).toThrow(UnsupportedContainerShapeError);
    expect(() => analyzer.extractAll()).toThrow(/must be assigned to a variable/);
  });

  it('extract() (legacy path, used by the ts-patch transformer) also throws for a bare return', () => {
    const analyzer = new Analyzer(makeProgram(BARE_RETURN_CODE), analysisContext());
    expect(() => analyzer.extract()).toThrow(UnsupportedContainerShapeError);
  });

  it('does not throw for the supported const-then-return shape', () => {
    const code = `
      import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
      function defineBuilderConfig(c: any): any { return c; }
      function useInterface<T>(): any { return null; }
      interface ILogger { log(msg: string): void; }
      class ConsoleLogger implements ILogger { log(msg: string) {} }

      export function buildContainer() {
        const container = defineBuilderConfig({
          injections: [
            { token: useInterface<ILogger>(), provider: ConsoleLogger },
          ],
        });
        return container;
      }
    `;
    const analyzer = new Analyzer(makeProgram(code), analysisContext());
    expect(() => analyzer.extractAll()).not.toThrow();
    expect(() => new Analyzer(makeProgram(code), analysisContext()).extract()).not.toThrow();
  });

  it('does not throw for export default defineBuilderConfig(...)', () => {
    const code = `
      import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
      function defineBuilderConfig(c: any): any { return c; }
      function useInterface<T>(): any { return null; }
      interface ILogger { log(msg: string): void; }
      class ConsoleLogger implements ILogger { log(msg: string) {} }

      export default defineBuilderConfig({
        injections: [
          { token: useInterface<ILogger>(), provider: ConsoleLogger },
        ],
      });
    `;
    const analyzer = new Analyzer(makeProgram(code), analysisContext());
    expect(() => analyzer.extractAll()).not.toThrow();
    expect(() => new Analyzer(makeProgram(code), analysisContext()).extract()).not.toThrow();
  });
});
