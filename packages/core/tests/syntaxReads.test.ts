import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { isKind } from '../src/analyzer/shared/nodeKinds';
import { child, children, parent, textOfName } from '../src/analyzer/shared/syntaxReads';
import { TSContext } from '../src/TSContext';

const file = ts.createSourceFile('probe.ts', 'const value = call(1, 2);', ts.ScriptTarget.Latest, true);
const declaration = (file.statements[0] as ts.VariableStatement).declarationList.declarations[0] as ts.VariableDeclaration;

describe('syntaxReads', () => {
  const syntax = TSContext.syntax();

  it('child, children and parent answer the node of the compiler', () => {
    const call = child<ts.CallExpression>(syntax, declaration, 'initializer');
    expect(call).toBe(declaration.initializer);
    expect(children<ts.Expression>(syntax, call as ts.CallExpression, 'arguments')).toEqual([...(call as ts.CallExpression).arguments]);
    expect(parent(syntax, declaration)).toBe(declaration.parent);
    expect(child(syntax, declaration, 'questionToken')).toBeUndefined();
    expect(children(syntax, declaration, 'members')).toEqual([]);
  });

  it('isKind narrows and names the kind, textOfName reads a name', () => {
    expect(isKind(syntax, declaration.name, 'Identifier')).toBe(true);
    expect(isKind(syntax, declaration.name, 'CallExpression')).toBe(false);
    expect(isKind(syntax, undefined, 'Identifier')).toBe(false);
    expect(textOfName(syntax, declaration.name)).toBe('value');
    expect(textOfName(syntax, undefined)).toBe('');
    expect(textOfName(syntax, declaration.initializer)).toBe('');
  });
});
