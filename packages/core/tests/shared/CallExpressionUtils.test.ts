import { describe, it, expect } from 'vitest';
import * as ts from 'typescript';
import { CallExpressionUtils } from '../../src/analyzer/utils/CallExpressionUtils';
import { TSContext } from '../../src/TSContext';
import { captureRoot, memoryProgram } from '../helpers/memoryModules';

const FILE = `${captureRoot('call-expression-utils')}/main.ts`;
const IMPORT = (names: string): string => `import { ${names} } from '@djodjonx/neosyringe';\n`;

/**
 * The call of `code` whose text starts with `needle`, in a real program where `@djodjonx/neosyringe` resolves to the
 * marker module, with the reads of its checker.
 */
function callOf(code: string, needle: string): { call: ts.CallExpression; syntax: ReturnType<typeof TSContext.syntax>; semantics: ReturnType<typeof TSContext.semantics> } {
  const program = memoryProgram(new Map([[FILE, code]]));
  const sourceFile = program.getSourceFile(FILE);
  if (!sourceFile) throw new Error('the program does not hold main.ts');
  let found: ts.CallExpression | undefined;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (ts.isCallExpression(node) && node.getText(sourceFile).startsWith(needle)) {
      found = node;
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  if (!found) throw new Error(`call not found: ${needle}`);
  return { call: found, syntax: TSContext.syntax(), semantics: TSContext.semantics(program.getTypeChecker()) };
}

describe('CallExpressionUtils', () => {
  describe('isDefineBuilderConfig', () => {
    it('imported defineBuilderConfig from the neosyringe package -> true', () => {
      const { call, syntax, semantics } = callOf(`${IMPORT('defineBuilderConfig')}export const c = defineBuilderConfig({ name: 'App', injections: [] });\n`, 'defineBuilderConfig(');
      expect(CallExpressionUtils.isDefineBuilderConfig(syntax, call, semantics)).toBe(true);
    });

    it('local function defineBuilderConfig -> false', () => {
      // The name alone matched this call before: a function of the same name that the package does not export is not the marker.
      const { call, syntax, semantics } = callOf(`function defineBuilderConfig(value: object) { return value; }\nexport const c = defineBuilderConfig({ name: 'App' });\n`, 'defineBuilderConfig(');
      expect(CallExpressionUtils.isDefineBuilderConfig(syntax, call, semantics)).toBe(false);
    });

    it('should return false for other calls', () => {
      const { call, syntax, semantics } = callOf(`${IMPORT('definePartialConfig')}export const c = definePartialConfig({ injections: [] });\n`, 'definePartialConfig(');
      expect(CallExpressionUtils.isDefineBuilderConfig(syntax, call, semantics)).toBe(false);
    });

    it('should return false for non-identifier expressions', () => {
      const { call, syntax, semantics } = callOf(`const obj = { method: () => 1 };\nexport const n = obj.method();\n`, 'obj.method(');
      expect(CallExpressionUtils.isDefineBuilderConfig(syntax, call, semantics)).toBe(false);
    });
  });

  describe('isDefinePartialConfig', () => {
    it('should return true for definePartialConfig call', () => {
      const { call, syntax, semantics } = callOf(`${IMPORT('definePartialConfig')}export const p = definePartialConfig({ injections: [] });\n`, 'definePartialConfig(');
      expect(CallExpressionUtils.isDefinePartialConfig(syntax, call, semantics)).toBe(true);
    });

    it('should return false for other calls', () => {
      const { call, syntax, semantics } = callOf(`${IMPORT('defineBuilderConfig')}export const c = defineBuilderConfig({ name: 'App' });\n`, 'defineBuilderConfig(');
      expect(CallExpressionUtils.isDefinePartialConfig(syntax, call, semantics)).toBe(false);
    });

    it('a local function definePartialConfig -> false', () => {
      const { call, syntax, semantics } = callOf(`function definePartialConfig(value: object) { return value; }\nexport const p = definePartialConfig({});\n`, 'definePartialConfig(');
      expect(CallExpressionUtils.isDefinePartialConfig(syntax, call, semantics)).toBe(false);
    });
  });

  describe('isDeclareContainerTokens', () => {
    it('should return true for declareContainerTokens call', () => {
      const { call, syntax, semantics } = callOf(`${IMPORT('declareContainerTokens')}interface ILogger { log(): void }\nexport const t = declareContainerTokens<{ ILogger: ILogger }>();\n`, 'declareContainerTokens<');
      expect(CallExpressionUtils.isDeclareContainerTokens(syntax, call, semantics)).toBe(true);
    });

    it('should return false for other calls', () => {
      const { call, syntax, semantics } = callOf(`${IMPORT('defineBuilderConfig')}export const c = defineBuilderConfig({ name: 'App' });\n`, 'defineBuilderConfig(');
      expect(CallExpressionUtils.isDeclareContainerTokens(syntax, call, semantics)).toBe(false);
    });

    it('a local function declareContainerTokens -> false', () => {
      const { call, syntax, semantics } = callOf(`function declareContainerTokens<T>(): T { return {} as T; }\nexport const t = declareContainerTokens<{ a: number }>();\n`, 'declareContainerTokens<');
      expect(CallExpressionUtils.isDeclareContainerTokens(syntax, call, semantics)).toBe(false);
    });
  });

  describe('isConfigCall', () => {
    it('should return true for defineBuilderConfig', () => {
      const { call, syntax, semantics } = callOf(`${IMPORT('defineBuilderConfig')}export const c = defineBuilderConfig({ name: 'App' });\n`, 'defineBuilderConfig(');
      expect(CallExpressionUtils.isConfigCall(syntax, call, semantics)).toBe(true);
    });

    it('should return true for definePartialConfig', () => {
      const { call, syntax, semantics } = callOf(`${IMPORT('definePartialConfig')}export const p = definePartialConfig({ injections: [] });\n`, 'definePartialConfig(');
      expect(CallExpressionUtils.isConfigCall(syntax, call, semantics)).toBe(true);
    });

    it('should return true for declareContainerTokens', () => {
      const { call, syntax, semantics } = callOf(`${IMPORT('declareContainerTokens')}interface ILogger { log(): void }\nexport const t = declareContainerTokens<{ ILogger: ILogger }>();\n`, 'declareContainerTokens<');
      expect(CallExpressionUtils.isConfigCall(syntax, call, semantics)).toBe(true);
    });

    it('should return false for other calls', () => {
      const { call, syntax, semantics } = callOf(`function someOtherFunction() { return 1; }\nexport const n = someOtherFunction();\n`, 'someOtherFunction(');
      expect(CallExpressionUtils.isConfigCall(syntax, call, semantics)).toBe(false);
    });
  });
});
