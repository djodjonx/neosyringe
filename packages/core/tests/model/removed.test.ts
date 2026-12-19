import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';

// The graph model holds no compiler object for the generator: the class symbols, the registration node, the node of a scope
// input and the parent class symbols are gone. The analyzer keeps them in its own table (`Analyzer.compilerTable()`).

const MODEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src/model/graph.ts');
const source = ts.createSourceFile(MODEL, readFileSync(MODEL, 'utf8'), ts.ScriptTarget.Latest, true);

/** The text of each member type of an interface of `model/graph.ts`, by member name. */
function membersOf(name: string): Map<string, string> {
  const declaration = source.statements.find((statement): statement is ts.InterfaceDeclaration =>
    ts.isInterfaceDeclaration(statement) && statement.name.text === name);
  if (declaration === undefined) throw new Error(`model/graph.ts declares no interface ${name}`);
  const members = new Map<string, string>();
  for (const member of declaration.members) {
    if (ts.isPropertySignature(member) && ts.isIdentifier(member.name)) members.set(member.name.text, member.type?.getText(source) ?? '');
  }
  return members;
}

describe('the graph model', () => {
  it('five fields gone from the model', () => {
    const service = membersOf('ServiceDefinition');
    expect([...service.keys()].filter((key) => ['implementationSymbol', 'tokenSymbol', 'registrationNode'].includes(key))).toEqual([]);
    expect([...membersOf('ScopeInput').keys()]).not.toContain('node');
    expect([...membersOf('DependencyGraph').keys()]).not.toContain('parentClassTokenSymbols');

    // No member of the three interfaces is typed with a compiler `Symbol` or `Node`.
    for (const name of ['ServiceDefinition', 'ScopeInput', 'DependencyGraph']) {
      for (const [member, type] of membersOf(name)) {
        expect(type, `${name}.${member}`).not.toMatch(/\b(?:Symbol|Node)\b/);
      }
    }
    // The import of the model names no `Symbol`: `Node` and `SourceFile` stay for the analysis errors (#326).
    const imported = source.statements.flatMap((statement) =>
      ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier) && statement.moduleSpecifier.text === 'typescript'
        ? [statement.importClause?.getText(source) ?? '']
        : []);
    expect(imported.join(' ')).not.toMatch(/\bSymbol\b/);
  });
});
