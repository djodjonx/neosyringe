import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { measure } from '../../scripts/ci/lib/architecture.mjs';

// Acceptance line -> test:
// A1 session-text-split::session.ts declares none of the moved names
// A2 session-text-split::session.ts re-exports every base name
// A3 session-text-split::the four modules exist and import no compiler, bundler, core value or session
// A4 session-text-split::mappings holds the line helpers and edits imports mappings only one way
// A5..A8 packages/unplugin/tests/{text/edits,text/mappings,moduleId,emittedMap}.test.ts
// A9 tests/e2e/golden-corpus.test.ts, tests/ci/core-exports.test.ts and tests/ci/architecture.test.ts (kept)
//
// The files are read as syntax, not imported: a re-export passes a "declares none" check, a declaration fails it.

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const src = 'packages/unplugin/src';
const SESSION = `${src}/session.ts`;
const MAPPINGS = `${src}/text/mappings.ts`;
const EDITS = `${src}/text/edits.ts`;
const MODULE_ID = `${src}/moduleId.ts`;
const EMITTED_MAP = `${src}/emittedMap.ts`;
const NEW_MODULES = [MAPPINGS, EDITS, MODULE_ID, EMITTED_MAP];

const MOVED_VALUES = [
  'VLQ_CHARS', 'vlq', 'isLineEnd', 'lineStartsOf', 'positionAt', 'isWordChar', 'mappedSegment', 'copiedOrigin',
  'encodeMappings', 'copiesToSegments', 'siblingSourceName', 'zeroLengthFirst', 'applyMappedEdits',
  'assertNoOverlappingContainerEdits', 'normalizeModuleId', 'CONTENT_QUERY_NAMES', 'isContentQuery', 'rawExtension',
  'programFileName', 'moduleExtension', 'PLAIN_JS_EXTENSIONS', 'MODULE_SCRIPT_EXTENSIONS', 'plainJavaScriptExtension',
  'refusedScriptExtension', 'shouldTransformId', 'rewriteEmittedOutput', 'composeInlineMap', 'composeMapText', 'bindSessions',
];
const MOVED_TYPES = ['SessionSourceMap', 'MappedCopy', 'MappedEdit', 'MapSource', 'SessionFileMap', 'EmittedSourceMap'];
const MOVED = new Set([...MOVED_VALUES, ...MOVED_TYPES]);

// Every name `session.ts` exported on 2c1e1100f, read from its source, but `rewritesIn`, `attachRewrites` and `analysisSnapshot`:
// the file transform plan moved them to `@djodjonx/neosyringe-core/app` (tests/ci/file-transform-plan.test.ts).
const BASE_EXPORTS = [
  'SessionSourceMap', 'ResolvedSessionConfig', 'DeclarationStore', 'SessionFileMap', 'SessionState', 'ProjectSlot',
  'sessionStateKey', 'SessionInput', 'SessionOutput', 'MappedCopy', 'MapSource', 'copiesToSegments', 'siblingSourceName',
  'normalizeModuleId', 'isContentQuery', 'programFileName', 'moduleExtension', 'plainJavaScriptExtension',
  'refusedScriptExtension', 'shouldTransformId', 'applyMappedEdits', 'blockingConfigMessage', 'openProjectSession',
  'closeSession', 'liveSession', 'revalidateSessions', 'trackSourceText', 'applyWatchChange', 'closeProjectSession',
  'sessionRoot', 'assertNoOverlappingContainerEdits', 'runCompilationSession', 'rewriteEmittedOutput',
];

const parse = (file: string): ts.SourceFile =>
  ts.createSourceFile(file, readFileSync(path.join(repo, file), 'utf8'), ts.ScriptTarget.Latest, true);

const isExported = (node: ts.Node): boolean =>
  (ts.canHaveModifiers(node) ? ts.getModifiers(node) ?? [] : []).some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword);

/** Names a file declares at its top level (a re-export or an import declares nothing). */
function declaredNames(file: ts.SourceFile): string[] {
  const names: string[] = [];
  for (const statement of file.statements) {
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name)) names.push(declaration.name.text);
      }
    } else if (
      (ts.isFunctionDeclaration(statement) || ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement)
        || ts.isClassDeclaration(statement) || ts.isEnumDeclaration(statement)) && statement.name
    ) {
      names.push(statement.name.text);
    }
  }
  return names;
}

/** Each exported name with the module it is re-exported from (`null`: declared in the file itself). */
function exportedNames(file: ts.SourceFile): Map<string, string | null> {
  const exported = new Map<string, string | null>();
  for (const statement of file.statements) {
    if (ts.isExportDeclaration(statement) && statement.exportClause && ts.isNamedExports(statement.exportClause)) {
      const from = statement.moduleSpecifier && ts.isStringLiteral(statement.moduleSpecifier) ? statement.moduleSpecifier.text : null;
      for (const element of statement.exportClause.elements) exported.set(element.name.text, from);
    }
  }
  const local = new Set<string>();
  for (const statement of file.statements) {
    if (!isExported(statement)) continue;
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name)) local.add(declaration.name.text);
      }
    } else if ('name' in statement && statement.name && ts.isIdentifier(statement.name as ts.Node)) {
      local.add((statement.name as ts.Identifier).text);
    }
  }
  for (const name of local) exported.set(name, null);
  return exported;
}

/** Module specifiers of a file, with whether the import brings a value. */
function importsOf(file: ts.SourceFile): { specifier: string; value: boolean }[] {
  const found: { specifier: string; value: boolean }[] = [];
  for (const statement of file.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
      const clause = statement.importClause;
      const bindings = clause?.namedBindings;
      const typeOnly = clause !== undefined && (clause.isTypeOnly
        || (clause.name === undefined && bindings !== undefined && ts.isNamedImports(bindings)
          && bindings.elements.length > 0 && bindings.elements.every((element) => element.isTypeOnly)));
      found.push({ specifier: statement.moduleSpecifier.text, value: !typeOnly });
    } else if (ts.isExportDeclaration(statement) && statement.moduleSpecifier && ts.isStringLiteral(statement.moduleSpecifier)) {
      found.push({ specifier: statement.moduleSpecifier.text, value: !statement.isTypeOnly });
    }
  }
  return found;
}

const resolvesTo = (from: string, specifier: string, target: string): boolean =>
  specifier.startsWith('.') && path.posix.join(path.posix.dirname(from), specifier).replace(/\.ts$/, '') === target.replace(/\.ts$/, '');

describe('session-text-split', () => {
  it('session.ts declares none of the moved names', () => {
    const declared = declaredNames(parse(SESSION));
    expect(declared.filter((name) => MOVED.has(name))).toEqual([]);
  });

  it('session.ts re-exports every base name', () => {
    const exported = exportedNames(parse(SESSION));
    expect(BASE_EXPORTS.filter((name) => !exported.has(name))).toEqual([]);
    const fromNew = (name: string): boolean => {
      const from = exported.get(name);
      return typeof from === 'string' && NEW_MODULES.some((module) => resolvesTo(SESSION, from, module));
    };
    expect(BASE_EXPORTS.filter((name) => MOVED.has(name) && !fromNew(name))).toEqual([]);
    // `blockingConfigMessage` left for configMessage.ts: session.ts cannot name the compiler any more.
    const stays = (name: string): boolean => exported.get(name) === null || (name === 'blockingConfigMessage' && exported.get(name) === './configMessage');
    expect(BASE_EXPORTS.filter((name) => !MOVED.has(name) && !stays(name))).toEqual([]);
  });

  it('the four modules exist and import no compiler, bundler, core value or session', () => {
    expect(NEW_MODULES.filter((file) => !existsSync(path.join(repo, file)))).toEqual([]);
    const forbidden = /^(typescript|unplugin|vite|rollup|webpack|esbuild)(\/|$)|^@(rollup|esbuild)\//;
    const offences: string[] = [];
    for (const file of NEW_MODULES) {
      for (const { specifier, value } of importsOf(parse(file))) {
        if (forbidden.test(specifier)) offences.push(`${file} imports ${specifier}`);
        if (resolvesTo(file, specifier, SESSION)) offences.push(`${file} imports session`);
        // `core/app` holds no compiler import: the text modules may take `copiesToSegments` and the overlap check from it.
        if (file.startsWith(`${src}/text/`) && specifier.startsWith('@djodjonx/neosyringe-core') && specifier !== '@djodjonx/neosyringe-core/app' && value) {
          offences.push(`${file} imports a value of ${specifier}`);
        }
      }
    }
    expect(offences).toEqual([]);
    // The architecture scan reaches the files, in a folder and at the root. Their two long functions were split (#330): none is long now.
    const report = measure(repo);
    const measured = (file: string, name: string): boolean => report.longFunctions.some((entry: { file: string; name: string }) => entry.file === file && entry.name === name);
    expect(measured(EDITS, 'applyMappedEdits')).toBe(false);
    expect(measured(EMITTED_MAP, 'composeMapText')).toBe(false);
    expect(report.typescriptImports.filter((file: string) => NEW_MODULES.includes(file))).toEqual([]);
  }, 180_000);

  it('mappings holds the line helpers and edits imports mappings only one way', () => {
    expect([MAPPINGS, EDITS, EMITTED_MAP].filter((file) => !existsSync(path.join(repo, file)))).toEqual([]);
    const mappings = parse(MAPPINGS);
    const names = new Set(declaredNames(mappings));
    expect(['isLineEnd', 'lineStartsOf', 'positionAt', 'encodeMappings', 'SessionSourceMap', 'MappedCopy'].filter((name) => !names.has(name))).toEqual([]);
    expect(importsOf(parse(EDITS)).some(({ specifier }) => resolvesTo(EDITS, specifier, MAPPINGS))).toBe(true);
    expect(importsOf(mappings).some(({ specifier }) => resolvesTo(MAPPINGS, specifier, EDITS))).toBe(false);
    const emitted = new Set(declaredNames(parse(EMITTED_MAP)));
    expect(['SessionFileMap', 'EmittedSourceMap'].filter((name) => !emitted.has(name))).toEqual([]);
  });
});
