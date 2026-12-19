import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { measure } from '../../scripts/ci/lib/architecture.mjs';

// Acceptance line -> test (`describe::test`):
// A1 host function size::no plugin or CLI function is longer than 100 lines
// A2 host function size::no plugin or CLI function has more than 5 parameters
// A3 host function size::the stored baseline keeps only the two ui templates
// A4 host function size::the plugin factory body holds no function longer than 20 lines
// boundary host function size::the scanner passes a function of 20 lines and fails one of 21
//
// A1 reads `longFunctions`, A2 reads `wideFunctions` of the real tree: the ratchet's own limits (100 lines, 5 positional
// parameters), whose boundaries architecture.test.ts proves. Only the two templates of packages/ui/src/html.ts stay long.
//
// A4 counts every function, method, accessor, arrow and function expression below the first argument of `createUnplugin`
// at any depth, `vite` and `rollup` blocks included, with the lines the ratchet counts (first token to last token). The
// argument itself is not counted here: the ratchet's 100-line limit (A1) bounds it.

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SLOW = 180_000;
const UI_HTML = 'packages/ui/src/html.ts';
const PLUGIN_INDEX = 'packages/unplugin/src/index.ts';
const FACTORY_LIMIT = 20;

type Sized = { name: string; lines: number };

function isFunctionLike(node: ts.Node): node is ts.FunctionLikeDeclaration {
  return (
    (ts.isFunctionDeclaration(node)
      || ts.isFunctionExpression(node)
      || ts.isArrowFunction(node)
      || ts.isMethodDeclaration(node)
      || ts.isGetAccessorDeclaration(node)
      || ts.isSetAccessorDeclaration(node)
      || ts.isConstructorDeclaration(node))
    && node.body !== undefined
  );
}

function nameOf(node: ts.FunctionLikeDeclaration, line: number): string {
  if (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node)) return node.name?.text ?? `<anonymous>:${line}`;
  if ((ts.isMethodDeclaration(node) || ts.isGetAccessorDeclaration(node) || ts.isSetAccessorDeclaration(node)) && node.name !== undefined) {
    return node.name.getText();
  }
  const parent = node.parent;
  if (ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name)) return parent.name.text;
  if (ts.isPropertyAssignment(parent)) return parent.name.getText();
  return `<anonymous>:${line}`;
}

/** The first argument of the first `createUnplugin(...)` call of a source text, or undefined. */
function factoryArgument(sourceFile: ts.SourceFile): ts.Expression | undefined {
  let found: ts.Expression | undefined;
  const visit = (node: ts.Node): void => {
    if (found !== undefined) return;
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'createUnplugin') {
      found = node.arguments[0];
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
}

/** Every function below the first argument of `createUnplugin`, longer than `limit` lines. The argument itself is not counted. */
function longFunctionsInFactory(text: string, limit: number): Sized[] {
  const sourceFile = ts.createSourceFile('index.ts', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const factory = factoryArgument(sourceFile);
  if (factory === undefined) throw new Error('no createUnplugin call with an argument');
  const found: Sized[] = [];
  const visit = (node: ts.Node): void => {
    if (node !== factory && isFunctionLike(node)) {
      const start = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line;
      const end = sourceFile.getLineAndCharacterOfPosition(node.getEnd()).line;
      const lines = end - start + 1;
      if (lines > limit) found.push({ name: nameOf(node, start + 1), lines });
    }
    ts.forEachChild(node, visit);
  };
  visit(factory);
  return found;
}

/** A plugin factory whose method `hook` has exactly `lines` lines, nested in a `vite` block and a plain object. */
function factoryWith(lines: number): string {
  const body = Array.from({ length: lines - 2 }, (_, index) => `        run(${index});`).join('\n');
  return [
    'export const plugin = createUnplugin((options) => {',
    '  return {',
    '    vite: {',
    '      hook() {',
    body,
    '      },',
    '    },',
    '  };',
    '});',
  ].join('\n');
}

describe('host function size', () => {
  it('no plugin or CLI function is longer than 100 lines', { timeout: SLOW }, () => {
    const long = measure(repo).longFunctions.map(
      (entry: { file: string; name: string }) => `${entry.file} ${entry.name}`,
    );
    expect(long).toEqual([`${UI_HTML} buildMainJs`, `${UI_HTML} buildProjectHtml`]);
  });

  it('no plugin or CLI function has more than 5 parameters', { timeout: SLOW }, () => {
    const wide = measure(repo).wideFunctions.map(
      (entry: { file: string; name: string; parameters: number }) => `${entry.file} ${entry.name} (${entry.parameters} parameters)`,
    );
    expect(wide).toEqual([]);
  });

  it('the stored baseline keeps only the two ui templates', { timeout: SLOW }, () => {
    const stored = JSON.parse(readFileSync(path.join(repo, 'architecture/baseline.json'), 'utf8')) as {
      longFunctions: { file: string; name: string; lines: number }[];
      wideFunctions: unknown[];
    };
    expect(stored.longFunctions.map((entry) => `${entry.file} ${entry.name}`)).toEqual([
      `${UI_HTML} buildMainJs`,
      `${UI_HTML} buildProjectHtml`,
    ]);
    expect(stored.wideFunctions).toEqual([]);
  });

  it('the scanner passes a function of 20 lines and fails one of 21', () => {
    expect(longFunctionsInFactory(factoryWith(20), FACTORY_LIMIT)).toEqual([]);
    expect(longFunctionsInFactory(factoryWith(21), FACTORY_LIMIT)).toEqual([{ name: 'hook', lines: 21 }]);
  });

  it('the plugin factory body holds no function longer than 20 lines', () => {
    const text = readFileSync(path.join(repo, PLUGIN_INDEX), 'utf8');
    const long = longFunctionsInFactory(text, FACTORY_LIMIT).map((entry) => `${entry.name} (${entry.lines} lines)`);
    expect(long).toEqual([]);
  });
});
