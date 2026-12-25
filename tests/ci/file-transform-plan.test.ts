import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { directTypescriptImports, measure, type ArchitectureReport } from '../../scripts/ci/lib/architecture.mjs';
import { recordOf } from './helpers/json';

// Acceptance line -> test:
// A1 no Analyzer, Generator or GraphValidator import in the plugin
// A6 marker names declared once
// A7 baseline drops, adds none

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MARKERS = ['defineBuilderConfig', 'definePartialConfig', 'declareContainerTokens', 'useInterface', 'useProperty'];

/** `.ts` files under a directory of the repository, repo-relative with `/`. */
function sourcesUnder(directory: string): string[] {
  const found: string[] = [];
  const walk = (relative: string): void => {
    for (const entry of readdirSync(path.join(root, relative), { withFileTypes: true })) {
      const next = path.posix.join(relative, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules' && entry.name !== 'dist') walk(next);
      } else if (next.endsWith('.ts') && !next.endsWith('.d.ts')) found.push(next);
    }
  };
  walk(directory);
  return found.sort();
}

function parsed(file: string): ts.SourceFile {
  return ts.createSourceFile(file, readFileSync(path.join(root, file), 'utf8'), ts.ScriptTarget.ESNext, true);
}

/** The names a file imports or re-exports by name, whatever the module. */
function importedNames(file: string): string[] {
  const names: string[] = [];
  for (const statement of parsed(file).statements) {
    if (ts.isImportDeclaration(statement)) {
      const bindings = statement.importClause?.namedBindings;
      if (bindings && ts.isNamedImports(bindings)) names.push(...bindings.elements.map((element) => (element.propertyName ?? element.name).text));
    } else if (ts.isExportDeclaration(statement) && statement.exportClause && ts.isNamedExports(statement.exportClause)) {
      names.push(...statement.exportClause.elements.map((element) => (element.propertyName ?? element.name).text));
    }
  }
  return names;
}

describe('file transform plan', () => {
  it('no Analyzer, Generator or GraphValidator import in the plugin', () => {
    const allowed = new Set(['packages/unplugin/src/buildEndUsages.ts', 'packages/unplugin/src/transformer.ts']);
    const offenders = sourcesUnder('packages/unplugin/src')
      .filter((file) => !allowed.has(file))
      .filter((file) => importedNames(file).some((name) => ['Analyzer', 'Generator', 'GraphValidator'].includes(name)));
    expect(offenders).toEqual([]);
  });

  it('marker names declared once', () => {
    const declaring: string[] = [];
    for (const file of sourcesUnder('packages').filter((candidate) => /^packages\/[^/]+\/src\//.test(candidate))) {
      let declares = false;
      const visit = (node: ts.Node): void => {
        if (ts.isArrayLiteralExpression(node)) {
          const strings = node.elements.filter(ts.isStringLiteralLike).map((element) => element.text);
          if (MARKERS.every((name) => strings.includes(name))) declares = true;
        }
        ts.forEachChild(node, visit);
      };
      visit(parsed(file));
      if (declares) declaring.push(file);
    }
    expect(declaring).toEqual(['packages/core/src/analyzer/shared/markerProvenance.ts']);
    const utils = parsed('packages/unplugin/src/markerUtils.ts');
    const fromApp = utils.statements.filter(ts.isImportDeclaration).some((statement) =>
      ts.isStringLiteral(statement.moduleSpecifier)
      && statement.moduleSpecifier.text === '@djodjonx/neosyringe-core/app'
      && statement.importClause?.namedBindings !== undefined
      && ts.isNamedImports(statement.importClause.namedBindings)
      && statement.importClause.namedBindings.elements.some((element) => element.name.text === 'NEO_MARKER_NAMES'));
    expect(fromApp, 'markerUtils.ts imports NEO_MARKER_NAMES from core/app').toBe(true);
  });

  it('baseline drops, adds none', () => {
    const base = recordOf(readFileSync(path.join(root, 'tests/ci/fixtures/ftp/base-baseline.json'), 'utf8'), 'base-baseline.json');
    const stored = recordOf(readFileSync(path.join(root, 'architecture/baseline.json'), 'utf8'), 'baseline.json');
    const measured = measure(root);
    const baseReport = base as unknown as ArchitectureReport;
    const storedReport = stored as unknown as ArchitectureReport;
    // The base predates the re-export rule of the analyzer: a new entry is a new direct import.
    const direct = directTypescriptImports(root);

    for (const [label, report] of [['baseline.json', storedReport], ['measure()', measured]] as const) {
      expect(report.typescriptImports.filter((file) => direct.includes(file) && !baseReport.typescriptImports.includes(file)), `${label}: new typescriptImports`).toEqual([]);
      expect(report.unlayeredFiles.filter((file) => !baseReport.unlayeredFiles.includes(file)), `${label}: new unlayeredFiles`).toEqual([]);
      expect(report.layerViolations, `${label}: layerViolations`).toEqual([]);
      const longer = report.longFunctions.filter((entry) => {
        const known = baseReport.longFunctions.find((item) => item.file === entry.file && item.name === entry.name);
        return known === undefined || entry.lines > known.lines;
      });
      expect(longer, `${label}: new or longer longFunctions`).toEqual([]);
      const wider = report.wideFunctions.filter((entry) => {
        const known = baseReport.wideFunctions.find((item) => item.file === entry.file && item.name === entry.name);
        return known === undefined || entry.parameters > known.parameters;
      });
      expect(wider, `${label}: new or wider wideFunctions`).toEqual([]);
      const cycles = new Set(baseReport.importCycles.map((cycle) => JSON.stringify(cycle)));
      expect(report.importCycles.filter((cycle) => !cycles.has(JSON.stringify(cycle))), `${label}: new importCycles`).toEqual([]);
      expect(report.typescriptImports.filter((file) => file.startsWith('packages/core/src/app/')), `${label}: core/src/app imports typescript`).toEqual([]);
      // what the move frees
      expect(report.typescriptImports, `${label}: session.ts and useInterfaceTransform.ts leave typescriptImports`).not.toContain('packages/unplugin/src/session.ts');
      expect(report.typescriptImports).not.toContain('packages/unplugin/src/useInterfaceTransform.ts');
      const longNames = report.longFunctions.map((entry) => entry.name);
      for (const name of ['compileWith', 'neoSyringeTransformer', 'collectUseSiteEdits']) expect(longNames, `${label}: ${name} leaves longFunctions`).not.toContain(name);
      expect(report.wideFunctions.map((entry) => entry.name), `${label}: attachRewrites leaves wideFunctions`).not.toContain('attachRewrites');
    }
  }, 180_000);

  it('the three array reads stay at their base count', () => {
    type Surface = Record<string, Record<string, Record<string, number>>>;
    const base = (recordOf(readFileSync(path.join(root, 'tests/ci/fixtures/ftp/base-baseline.json'), 'utf8'), 'base-baseline.json') as unknown as { compilerSurface: Surface }).compilerSurface;
    const stored = (recordOf(readFileSync(path.join(root, 'architecture/baseline.json'), 'utf8'), 'baseline.json') as unknown as { compilerSurface: Surface }).compilerSurface;
    const measured = measure(root).compilerSurface as Surface;
    // `Syntax.startWithDocOf` reads `Node.getStart(file, true)` and `Semantics.typeTextAt` reads `typeToString(type, node, flags)`: both
    // reads left the analyzer for the bindings, one read each in the classic binding and one in the native binding. Nothing else may grow.
    // `getSymbolAtLocation`, `getTypeAtLocation` and `getTypeOfSymbol` are not listed: the single read of each is the list read, so
    // each keeps its base count and nothing may grow.
    // The reads of the project options and of the resolution mode left the analyzer for the bindings (#404), each at most the
    // count the analyzer lost: the emit folders, `getModeForUsageLocation`, and `getCompilerOptions` for the folders and the disk.
    // Three reads are NEW, not moved from the analyzer: the reason of the compiler for an unresolved import needs them (#480,
    // Acceptance 2). `getSemanticDiagnostics` asks for the diagnostics of the file, `DiagnosticRelatedInformation.start` finds the
    // one at the import, and `DiagnosticMessageChain.messageText` reads the head of a chained message.
    // One more is NEW: the transformer reads `ts.sys` to know the TypeScript server of an editor, where it must not run
    // (tests/e2e/patched-typescript.test.ts).
    // One more read is NEW: the file an import resolves to, which the classic session gives at its real path when it is the source of
    // a linked workspace package.
    const allowed: Record<string, number> = {
      'unplugin ts.sys': 1,
      'bindings Node.getSourceFile': 6,
      'bindings Node.getStart': 3,
      'bindings TypeChecker.typeToString': 2,
      'bindings ts.TypeFormatFlags': 2,
      'bindings CompilerOptions.declarationDir': 1,
      'bindings CompilerOptions.outDir': 1,
      'bindings CompilerOptions.rootDir': 1,
      'bindings Program.getModeForUsageLocation': 1,
      'bindings ScriptReferenceHost.getCompilerOptions': 2,
      'bindings Program.getSemanticDiagnostics': 1,
      'bindings DiagnosticRelatedInformation.start': 1,
      'bindings DiagnosticMessageChain.messageText': 1,
      'bindings ResolvedModule.resolvedFileName': 3,
    };
    expect(stored, 'the stored surface is the measured one').toEqual(measured);
    for (const [label, surface] of [['baseline.json', stored], ['measure()', measured]] as const) {
      const grown: string[] = [];
      for (const [area, owners] of Object.entries(surface)) {
        for (const [owner, members] of Object.entries(owners)) {
          for (const [member, count] of Object.entries(members)) {
            const key = `${area} ${owner}.${member}`;
            const before = base[area]?.[owner]?.[member] ?? 0;
            if (count > Math.max(before, allowed[key] ?? 0)) grown.push(`${key}: ${before} -> ${count}`);
          }
        }
      }
      expect(grown, `${label}: compilerSurface grew`).toEqual([]);
    }
  }, 180_000);

  it('the reads that left the analyzer are counted in the bindings', () => {
    type Surface = Record<string, Record<string, Record<string, number>>>;
    const stored = (recordOf(readFileSync(path.join(root, 'architecture/baseline.json'), 'utf8'), 'baseline.json') as unknown as { compilerSurface: Surface }).compilerSurface;
    const measured = measure(root).compilerSurface as Surface;
    // A destructuring is not a property access: the ratchet does not count it, and the allowance would let a later read in.
    for (const [label, surface] of [['baseline.json', stored], ['measure()', measured]] as const) {
      expect(surface['bindings']?.['CompilerOptions'], `${label}: the emit folders`).toEqual({ declarationDir: 1, outDir: 1, rootDir: 1 });
      expect(surface['bindings']?.['Program']?.['getModeForUsageLocation'], `${label}: the mode of the import`).toBe(1);
      expect(surface['bindings']?.['ScriptReferenceHost']?.['getCompilerOptions'], `${label}: the options of the project`).toBe(2);
    }
  }, 180_000);

  it('the new port members have a row in compiler-port.json', () => {
    const mapping = recordOf(readFileSync(path.join(root, 'architecture/compiler-port.json'), 'utf8'), 'compiler-port.json') as unknown as {
      rows: Record<string, string>;
      added?: Record<string, string>;
    };
    expect(mapping.rows['ts.isExpressionStatement']).toBe('syntax.is');
    expect(mapping.rows['ts.isTaggedTemplateExpression']).toBe('syntax.is');
    expect(mapping.rows['ExpressionStatement.expression']).toBe('syntax.childOf');
    expect(mapping.rows['TaggedTemplateExpression.tag']).toBe('syntax.childOf');
    expect(mapping.rows['ts.TypeFormatFlags']).toBe('semantics.typeTextAt');
    // A member answered by an operation of its own: the row of `Node.getStart` stays `syntax.spanOf`.
    expect(mapping.added?.['syntax.startWithDocOf']).toBe('Node.getStart(sourceFile, true)');
    expect(mapping.added?.['semantics.typeTextAt']).toBe('TypeChecker.typeToString(type, node, flags)');
  });
});
