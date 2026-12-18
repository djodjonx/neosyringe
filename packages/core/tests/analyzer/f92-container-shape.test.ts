import { describe, expect, it } from 'vitest';
import * as ts from 'typescript';
import { Analyzer } from '../../src/analyzer/Analyzer';
import { fixHintOf, toActionableDiagnostic } from '../../src/analyzer/errors';
import { UNSUPPORTED_SHAPE_MESSAGE } from '../../src/analyzer/errors/registrationErrors';
import type { AnalysisError } from '../../src/analyzer/types';
import { createVirtualProgram } from '../helpers/createVirtualProgram';
import { captureRoot, memoryProgram } from '../helpers/memoryModules';
import { analysisContext } from '../helpers/analysisContext';

/**
 * A `defineBuilderConfig(...)` that is neither assigned nor `export default` is a diagnostic of the
 * file, at the call. The graph step still throws; these tests read `extractForFile` and `extractAllErrors`.
 */

const FILE = 'unsupported-shape.ts';

const BARE_RETURN = `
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

const ASSIGNED = `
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

const HINT = 'Assign the container to a const, then return the const.';

function builderCalls(sourceFile: ts.SourceFile): ts.CallExpression[] {
  const found: ts.CallExpression[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && node.expression.getText(sourceFile) === 'defineBuilderConfig') found.push(node);
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
}

function unsupported(errors: readonly AnalysisError[]): AnalysisError[] {
  return errors.filter((error) => error.code === 'NEO_CONFIG_UNSUPPORTED');
}

function analyzeFile(source: string): { errors: AnalysisError[]; call: ts.CallExpression } {
  const program = createVirtualProgram(FILE, source, {});
  const sourceFile = program.getSourceFile(FILE);
  if (sourceFile === undefined) throw new Error(`file missing: ${FILE}`);
  const call = builderCalls(sourceFile)[0];
  if (call === undefined) throw new Error('defineBuilderConfig call missing');
  return { errors: new Analyzer(program, analysisContext()).extractForFile(sourceFile.fileName).errors, call };
}

describe('f92 container shape', () => {
  it('a bare return is one NEO_CONFIG_UNSUPPORTED at the call', () => {
    const { errors, call } = analyzeFile(BARE_RETURN);
    expect(errors).toHaveLength(1);
    const error = errors[0];
    if (error === undefined) throw new Error('diagnostic missing');
    expect(error.code).toBe('NEO_CONFIG_UNSUPPORTED');
    expect(error.type).toBe('unsupported');
    expect(error.message).toBe(UNSUPPORTED_SHAPE_MESSAGE);
    expect(error.node.getStart()).toBe(call.getStart());
    expect(error.node.getWidth()).toBe(call.getWidth());
  });

  it('two bare returns give two errors', () => {
    const fileA = captureRoot('f92-a.ts');
    const fileB = captureRoot('f92-b.ts');
    const source = (name: string): string => `
      import { defineBuilderConfig } from '@djodjonx/neosyringe';
      export class Service {}
      export function ${name}() {
        return defineBuilderConfig({ injections: [{ token: Service }] });
      }
    `;
    const program = memoryProgram(new Map([[fileA, source('makeA')], [fileB, source('makeB')]]));
    const analyzer = new Analyzer(program, analysisContext());
    expect(unsupported(analyzer.extractForFile(fileA).errors)).toHaveLength(1);
    expect(unsupported(analyzer.extractForFile(fileB).errors)).toHaveLength(1);
    expect(unsupported(analyzer.extractAllErrors())).toHaveLength(2);
  });

  it('the assigned form gives none', () => {
    const { errors } = analyzeFile(ASSIGNED);
    expect(unsupported(errors)).toHaveLength(0);
  });

  it('a rejected builder of file A is not reported on file B', () => {
    const fileA = captureRoot('f92-bare.ts');
    const fileB = captureRoot('f92-other.ts');
    const bare = `
      import { defineBuilderConfig } from '@djodjonx/neosyringe';
      export class Service {}
      export function makeContainer() {
        return defineBuilderConfig({ injections: [{ token: Service }] });
      }
    `;
    const other = `
      import { defineBuilderConfig } from '@djodjonx/neosyringe';
      interface Port { n: number }
      class NeedsPort { constructor(readonly port: Port) {} }
      export const config = defineBuilderConfig({ injections: [{ token: NeedsPort }] });
    `;
    const program = memoryProgram(new Map([[fileA, bare], [fileB, other]]));
    const analyzer = new Analyzer(program, analysisContext());
    const onB = analyzer.extractForFile(fileB).errors;
    expect(unsupported(analyzer.extractForFile(fileA).errors)).toHaveLength(1);
    expect(unsupported(onB)).toHaveLength(0);
    expect(onB.some((error) => error.code === 'NEO_MISSING_PROVIDER')).toBe(true);
    expect(unsupported(analyzer.extractAllErrors())).toHaveLength(1);
  });

  it('container-shape has its own fix', () => {
    expect(fixHintOf({ code: 'NEO_CONFIG_UNSUPPORTED', reason: 'container-shape' })).toBe(HINT);
    const { errors } = analyzeFile(BARE_RETURN);
    const error = errors[0];
    if (error === undefined) throw new Error('diagnostic missing');
    expect(toActionableDiagnostic(error).hint).toBe(HINT);
  });
});
