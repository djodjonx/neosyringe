import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import * as ts from 'typescript';
import { type ArchitectureReport, measure } from '../../scripts/ci/lib/architecture.mjs';

// Acceptance line -> test (`describe::test`):
// A1 model layer::the tree has no analyzer -> generator entry
// A2 model layer::the generator imports exactly four analyzer modules
// A3 model layer::model files are scanned, break no rule, an added import is one violation
// A4 model layer::only model/graph.ts imports typescript in model
// A5 model layer::every moved name is declared in model and kept by its old path
//
// The real `measure()` reads the real tree. The model files are read as text or through the TypeScript checker:
// no test imports `src/model`.

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const CORE = 'packages/core/src';
const MODEL = `${CORE}/model`;
const GRAPH = `${MODEL}/graph.ts`;
const SLOW = 180_000;

const scratch: string[] = [];
afterEach(() => {
  for (const directory of scratch.splice(0)) rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

let measured: ArchitectureReport | undefined;
/** The real tree, measured once for the file. */
function realReport(): ArchitectureReport {
  measured ??= measure(repo);
  return measured;
}

describe('model layer', () => {
  it('the tree has no analyzer -> generator entry', { timeout: SLOW }, () => {
    const entries = realReport().layerViolations.filter((entry) => entry.rule === 'analyzer -> generator');
    expect(entries).toEqual([]);
  });

  it('the generator imports exactly four analyzer modules', { timeout: SLOW }, () => {
    const targets = [
      ...new Set(realReport().layerViolations.filter((entry) => entry.rule === 'generator -> analyzer').map((entry) => entry.to)),
    ].sort();
    expect(targets).toEqual(
      [
        `${CORE}/analyzer/Analyzer.ts`,
        `${CORE}/analyzer/shared/TokenResolverService.ts`,
        `${CORE}/analyzer/shared/markerProvenance.ts`,
        `${CORE}/analyzer/shared/tokenDescriptor.ts`,
      ].sort(),
    );
  });

  it('model files are scanned, break no rule, an added import is one violation', { timeout: SLOW }, () => {
    // The model holds files, and no rule is broken on the real tree.
    expect(existsSync(path.join(repo, GRAPH)), `${GRAPH} exists`).toBe(true);
    const report = realReport();
    expect(report.unlayeredFiles.filter((file) => file.startsWith(`${MODEL}/`))).toEqual([]);
    expect(report.layerViolations.filter((entry) => entry.from.startsWith(`${MODEL}/`))).toEqual([]);

    // A copy of the real graph file plus one analyzer import: the rule names both files. The copy is scanned.
    const root = mkdtempSync(path.join(tmpdir(), 'model-layer-'));
    scratch.push(root);
    const analyzerFile = `${CORE}/analyzer/added.ts`;
    const files: Record<string, string> = {
      [GRAPH]: `${readFileSync(path.join(repo, GRAPH), 'utf8')}\nimport { added } from '../analyzer/added';\nexport const reads = added;\n`,
      [analyzerFile]: 'export const added = 1;\n',
    };
    mkdirSync(path.join(root, 'architecture'), { recursive: true });
    writeFileSync(path.join(root, 'architecture/map.json'), readFileSync(path.join(repo, 'architecture/map.json')));
    for (const [file, source] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      writeFileSync(path.join(root, file), source);
    }
    expect(measure(root).layerViolations).toEqual([{ from: GRAPH, to: analyzerFile, rule: 'model -> analyzer' }]);
  });

  it('only model/graph.ts imports typescript in model', { timeout: SLOW }, () => {
    const inModel = (files: string[]): string[] => files.filter((file) => file.startsWith(`${MODEL}/`));
    expect(inModel(realReport().typescriptImports)).toEqual([GRAPH]);
    const stored = JSON.parse(readFileSync(path.join(repo, 'architecture/baseline.json'), 'utf8')) as ArchitectureReport;
    expect(inModel(stored.typescriptImports)).toEqual([GRAPH]);
  });

  it('every moved name is declared in model and kept by its old path', { timeout: SLOW }, () => {
    // old module -> the names it keeps. `null`: every export it has.
    const KEPT: ReadonlyArray<readonly [string, readonly string[] | null]> = [
      [`${CORE}/analyzer/types.ts`, null],
      [`${CORE}/generator/cycleSearch.ts`, null],
      [`${CORE}/analyzer/shared/multiOnlyParameter.ts`, null],
      [`${CORE}/analyzer/shared/aliasLinks.ts`, ['aliasPlanOf', 'orderingDependencies', 'AliasPlan']],
      [`${CORE}/analyzer/utils/TokenUtils.ts`, ['getSimpleName']],
      [`${CORE}/analyzer/shared/constants.ts`, ['FACTORY_NAME_SANITIZER']],
      [
        `${CORE}/analyzer/shared/tokensManifest.ts`,
        ['TokensManifest', 'TokenManifestEntry', 'TokenManifestTypeExport', 'TOKENS_MANIFEST_SCHEMA_VERSION'],
      ],
      [`${CORE}/analyzer/parsers/ConfigParser.ts`, ['exportedRootIds']],
      [`${CORE}/analyzer/shared/artifactIdentity.ts`, null],
    ];
    // This one stays declared in the old module, the other exports of that module move.
    const STAYS = new Map([[`${CORE}/analyzer/shared/artifactIdentity.ts`, 'resolveArtifactIdentity']]);

    const program = ts.createProgram({
      rootNames: KEPT.map(([file]) => path.join(repo, file)),
      options: {
        target: ts.ScriptTarget.ESNext,
        module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        strict: true,
        skipLibCheck: true,
        noEmit: true,
        types: [],
      },
    });
    const checker = program.getTypeChecker();
    const modelDirectory = path.join(repo, MODEL) + path.sep;
    const problems: string[] = [];
    for (const [file, names] of KEPT) {
      const sourceFile = program.getSourceFile(path.join(repo, file));
      const moduleSymbol = sourceFile ? checker.getSymbolAtLocation(sourceFile) : undefined;
      if (!moduleSymbol) {
        problems.push(`${file}: not a module of the program`);
        continue;
      }
      const exported = new Map(checker.getExportsOfModule(moduleSymbol).map((symbol) => [symbol.getName(), symbol]));
      const stays = STAYS.get(file);
      const wanted = names ?? [...exported.keys()].filter((name) => name !== stays);
      if (names === null && wanted.length === 0) problems.push(`${file}: exports nothing`);
      if (stays !== undefined && !exported.has(stays)) problems.push(`${file}: no longer exports ${stays}`);
      for (const name of wanted) {
        const symbol = exported.get(name);
        if (!symbol) {
          problems.push(`${file}: no longer exports ${name}`);
          continue;
        }
        const target = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
        const declarations = (target.declarations ?? []).map((declaration) => path.normalize(declaration.getSourceFile().fileName));
        if (declarations.length === 0 || !declarations.every((declared) => declared.startsWith(modelDirectory))) {
          problems.push(`${file}: ${name} is declared in ${declarations.map((declared) => path.relative(repo, declared)).join(', ')}, not in ${MODEL}`);
        }
      }
    }
    expect(problems).toEqual([]);
  });
});
