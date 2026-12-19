import * as ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import type { NodeRef } from '../src/compiler';
import { TSContext } from '../src/TSContext';

afterEach(() => {
  TSContext.reset();
});

/** The real module with `Identifier` and `StringLiteral` swapped: the same node reads as the other kind. */
function swappedKinds(): typeof ts {
  const kinds: Record<string, unknown> = { ...ts.SyntaxKind };
  kinds['Identifier'] = ts.SyntaxKind.StringLiteral;
  kinds['StringLiteral'] = ts.SyntaxKind.Identifier;
  return { ...ts, SyntaxKind: kinds as unknown as typeof ts.SyntaxKind };
}

/** The identifier `value` of `const value = 1;`. */
function identifierNode(): NodeRef {
  const file = ts.createSourceFile('probe.ts', 'const value = 1;', ts.ScriptTarget.Latest, true);
  const declaration = (file.statements[0] as ts.VariableStatement).declarationList.declarations[0] as ts.VariableDeclaration;
  return declaration.name;
}

describe('TSContext.syntax', () => {
  it('syntax follows the module set on TSContext', () => {
    const node = identifierNode();
    expect(TSContext.syntax().kindOf(node)).toBe('Identifier');

    TSContext.ts = swappedKinds();
    expect(TSContext.syntax().kindOf(node)).toBe('StringLiteral');
    expect(TSContext.syntax().is(node, 'StringLiteral')).toBe(true);

    TSContext.reset();
    expect(TSContext.syntax().kindOf(node)).toBe('Identifier');
  });
});
