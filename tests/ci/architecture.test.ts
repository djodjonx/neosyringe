import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import { type ArchitectureReport, check, checkRecord, measure } from '../../scripts/ci/lib/architecture.mjs';

// Acceptance line -> test (`describe::test`):
// A1 architecture ratchet::check names both files of an added generator import, none when zero added
// A2 architecture ratchet::lists a file that imports typescript, type-only and value
// A3 architecture ratchet::reports 101 lines and 6 parameters, not 100 and 5, with names
// A4 architecture ratchet::check prints each stale stored entry, one and all
// A5 architecture ratchet::check fails on a counter at measured plus one and minus one
// A6 architecture ratchet::the command output equals the stored baseline byte for byte
// A6 architecture ratchet::an unchanged tree has no message
// A7 architecture ratchet::names a core file that is in no layer
// A8 architecture ratchet::the decision record exists and names every layer of the map
// A9 architecture ratchet::--surface prints a known compiler member row
// B1 architecture ratchet::the analyzer surface has no read of a syntax member
// B2 architecture ratchet::the ratchet gains no entry against the base
// grouped-reads A2 architecture ratchet of the bindings::the measured bindings surface holds one call site per array read
// grouped-reads A3 architecture ratchet of the bindings::the stored bindings surface equals the measured one with one site per array read
//
// A temp root holds `architecture/map.json` (a copy of the real one) and the sources a test writes. `measure(root)`
// reads `<root>/architecture/map.json` and scans `<root>/packages/*/src/**/*.ts`.

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const command = path.join(repo, 'scripts/ci/architecture.mjs');
const fixtures = path.join(repo, 'tests/ci/fixtures/architecture');
const SLOW = 180_000;

const temporaryRoots: string[] = [];

afterEach(() => {
  for (const root of temporaryRoots.splice(0)) rmSync(root, { recursive: true, force: true });
});

/** A temp root holding the real map and `files` (repo-relative posix path -> source). Removed after the test. */
function makeRoot(files: Record<string, string>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'architecture-'));
  temporaryRoots.push(root);
  mkdirSync(path.join(root, 'architecture'), { recursive: true });
  cpSync(path.join(repo, 'architecture/map.json'), path.join(root, 'architecture/map.json'));
  for (const [file, source] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), source);
  }
  return root;
}

function readBaseline(): ArchitectureReport {
  return JSON.parse(readFileSync(path.join(repo, 'architecture/baseline.json'), 'utf8')) as ArchitectureReport;
}

const CORE = 'packages/core/src';
const GENERATOR = `${CORE}/generator/g.ts`;
const PARSER = `${CORE}/analyzer/parsers/p.ts`;

/** A function of exactly `lines` lines. */
function functionOf(name: string, lines: number): string {
  return [`export function ${name}() {`, ...Array.from({ length: lines - 2 }, () => '  void 0;'), '}'].join('\n');
}

describe('architecture ratchet', () => {
  it('check names both files of an added generator import, none when zero added', () => {
    const base = { [PARSER]: 'export const p = 1;\n', [GENERATOR]: 'export const g = 1;\n' };
    const baseReport = measure(makeRoot(base));
    expect(check(measure(makeRoot(base)), baseReport)).toEqual([]);

    const added = measure(
      makeRoot({ ...base, [GENERATOR]: "import { p } from '../analyzer/parsers/p';\nexport const g = p;\n" }),
    );
    expect(added.layerViolations).toEqual([{ from: GENERATOR, to: PARSER, rule: 'generator -> analyzer' }]);
    const messages = check(added, baseReport);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain(GENERATOR);
    expect(messages[0]).toContain(PARSER);
  });

  it('lists a file that imports typescript, type-only and value', () => {
    const base = {
      [`${CORE}/generator/clean.ts`]: 'export const clean = 1;\n',
      'packages/unplugin/src/transformer.ts': "import * as ts from 'typescript';\nexport const t = ts.version;\n",
    };
    const baseReport = measure(makeRoot(base));
    expect(baseReport.typescriptImports).toEqual([]);

    const typeOnly = `${CORE}/generator/type-only.ts`;
    const value = `${CORE}/generator/value.ts`;
    const reExport = `${CORE}/generator/re-export.ts`;
    const added = measure(
      makeRoot({
        ...base,
        [typeOnly]: "import type * as ts from 'typescript';\nexport type N = ts.Node;\n",
        [value]: "import * as ts from 'typescript';\nexport const k = ts.SyntaxKind;\n",
        [reExport]: "export type { Node } from 'typescript';\n",
      }),
    );
    expect(added.typescriptImports).toEqual([reExport, typeOnly, value]);
    const messages = check(added, baseReport);
    expect(messages).toHaveLength(3);
    for (const file of [typeOnly, value, reExport]) {
      expect(messages.filter((message) => message.includes(file))).toHaveLength(1);
    }
  });

  it('reports 101 lines and 6 parameters, not 100 and 5, with names', () => {
    const file = `${CORE}/generator/sizes.ts`;
    const six = 'a: number, b: number, c: number, d: number, e: number, f: number';
    const source = [
      functionOf('exactly100', 100),
      functionOf('over101', 101),
      'export function exactlyFive(a: number, b: number, c: number, d: number, e: number) { return a; }',
      `export function overSix(${six}) { return a; }`,
      `export const arrowSix = (${six}) => a;`,
      `export const anonymous = [(${six}) => a];`,
      `export class K { constructor(private readonly a: number, private b: number, c: number, d: number, e: number, f: number) {} }`,
      'export function withThis(this: void, a: number, b: number, c: number, d: number, e: number) { return a; }',
      'export function withRest(a: number, b: number, c: number, d: number, ...rest: number[]) { return a; }',
      'export function withPattern({ a }: { a: number }, [b]: number[], c: number, d: number, e: number) { return a; }',
      `declare function declaredSix(${six}): void;`,
      `export interface Shape { method(${six}): void }`,
    ].join('\n');
    const anonymousLine = source.split('\n').findIndex((line) => line.startsWith('export const anonymous')) + 1;
    const report = measure(makeRoot({ [file]: source }));

    expect(report.longFunctions).toEqual([{ file, name: 'over101', lines: 101 }]);
    expect(
      report.wideFunctions.map((entry) => `${entry.name}:${entry.parameters}`).sort(),
    ).toEqual(['arrowSix:6', 'constructor:6', 'overSix:6', `<anonymous>:${anonymousLine}:6`].sort());
    expect(report.wideFunctions.every((entry) => entry.file === file)).toBe(true);
  });

  it('check prints each stale stored entry, one and all', () => {
    const file = `${CORE}/generator/g.ts`;
    const orphan = `${CORE}/orphan.ts`;
    const withBoth = measure(
      makeRoot({
        [PARSER]: 'export const p = 1;\n',
        [file]: "import { p } from '../analyzer/parsers/p';\nexport const g = p;\n",
        [orphan]: 'export const o = 1;\n',
      }),
    );
    expect(withBoth.layerViolations).toHaveLength(1);
    expect(withBoth.unlayeredFiles).toEqual([orphan]);

    const fixedViolation = { ...withBoth, layerViolations: [] };
    const one = check(fixedViolation, withBoth);
    expect(one).toHaveLength(1);
    expect(one[0]).toContain(file);
    expect(one[0]).toContain(PARSER);

    const fixedOrphan = { ...withBoth, unlayeredFiles: [] };
    const other = check(fixedOrphan, withBoth);
    expect(other).toHaveLength(1);
    expect(other[0]).toContain(orphan);

    const all = check({ ...withBoth, layerViolations: [], unlayeredFiles: [] }, withBoth);
    expect(all).toHaveLength(2);
    expect(all.filter((message) => message.includes(file))).toHaveLength(1);
    expect(all.filter((message) => message.includes(orphan))).toHaveLength(1);
  });

  it('check fails on a counter at measured plus one and minus one', () => {
    const root = makeRoot({
      [`${CORE}/TSContext.ts`]:
        'export class TSContext { static ts = 1; static projectRoot = ""; static knownProjectRoot = ""; '
        + 'static runWithProjectRoot(root: string, fn: () => void) { fn(); } }\n',
      [`${CORE}/analyzer/a.ts`]:
        "import { TSContext } from '../TSContext';\nexport const x = [TSContext.ts, TSContext.ts, TSContext.projectRoot];\n",
      [`${CORE}/analyzer/b.ts`]:
        "import { TSContext as C } from '../TSContext';\nexport const y = C.ts;\nC.runWithProjectRoot('r', () => 1);\n",
      'packages/lsp/src/h.ts':
        "import { TSContext } from '@djodjonx/neosyringe-core/context';\nexport const z = TSContext.knownProjectRoot;\n",
      [`${CORE}/generator/c1.ts`]: "import { two } from './c2';\nexport const one = two;\n",
      [`${CORE}/generator/c2.ts`]: "import { one } from './c1';\nexport const two = one;\n",
    });
    const measured = measure(root);
    expect(measured.globalCompilerReads).toBe(3);
    expect(measured.ambientRootReads).toBe(3);
    expect(measured.importCycles).toEqual([[`${CORE}/generator/c1.ts`, `${CORE}/generator/c2.ts`]]);

    expect(check(measured, measured)).toEqual([]);
    for (const counter of ['globalCompilerReads', 'ambientRootReads'] as const) {
      for (const delta of [1, -1]) {
        const messages = check(measured, { ...measured, [counter]: measured[counter] + delta });
        expect(messages).toHaveLength(1);
        expect(messages[0]).toContain(counter);
      }
    }
  });

  it('the command output equals the stored baseline byte for byte', { timeout: SLOW }, () => {
    const stored = readFileSync(path.join(repo, 'architecture/baseline.json'), 'utf8');
    const baseline = JSON.parse(stored) as ArchitectureReport;
    expect(baseline.unlayeredFiles).toEqual([]);
    // The generator reads the model only: no layer rule is broken any more.
    expect(baseline.layerViolations).toEqual([]);
    expect(baseline.globalCompilerReads).toBeGreaterThan(0);
    expect(baseline.ambientRootReads).toBe(0);

    const printed = execFileSync('node', [command, '--json'], { cwd: repo, encoding: 'utf8', maxBuffer: 1 << 26 });
    expect(printed).toBe(stored);
    expect(printed).toBe(`${JSON.stringify(JSON.parse(printed), null, 2)}\n`);
  });

  it('an unchanged tree has no message', { timeout: SLOW }, () => {
    const measured = measure(repo);
    // A measure that finds nothing would equal an empty baseline: the tree has known entries.
    expect(measured.typescriptImports.length).toBeGreaterThan(0);
    expect(measured.globalCompilerReads).toBeGreaterThan(0);
    expect(measured.unlayeredFiles).toEqual([]);
    expect(check(measured, readBaseline())).toEqual([]);
  });

  it('no global compiler read is left', { timeout: SLOW }, () => {
    expect(measure(repo).globalCompilerReads).toBe(0);
    expect(readBaseline().globalCompilerReads).toBe(0);
    // The measure is not blind: a planted read counts.
    const planted = makeRoot({
      [`${CORE}/TSContext.ts`]: 'export class TSContext { static ts = {}; }\n',
      [`${CORE}/bindings/b.ts`]: "import { TSContext } from '../TSContext';\nexport const x = TSContext.ts;\n",
    });
    expect(measure(planted).globalCompilerReads).toBe(1);
  });

  it('names a core file that is in no layer', () => {
    const base = { [GENERATOR]: 'export const g = 1;\n', [PARSER]: 'export const p = 1;\n' };
    const baseReport = measure(makeRoot(base));
    expect(baseReport.unlayeredFiles).toEqual([]);

    const orphan = `${CORE}/orphan.ts`;
    const added = measure(
      makeRoot({
        ...base,
        [orphan]: "import { g } from './generator/g';\nexport const o = g;\n",
        [PARSER]: "import { o } from '../../orphan';\nexport const p = o;\n",
        [`${CORE}/orphan.test.ts`]: 'export const ignored = 1;\n',
      }),
    );
    expect(added.unlayeredFiles).toEqual([orphan]);
    expect(added.layerViolations).toEqual([
      { from: PARSER, to: orphan, rule: 'analyzer -> unlayered' },
      { from: orphan, to: GENERATOR, rule: 'unlayered -> generator' },
    ]);
    const messages = check(added, baseReport);
    expect(messages).toHaveLength(3);
    for (const message of messages) expect(message).toContain(orphan);
  });

  it('the tree is fully layered', { timeout: SLOW }, () => {
    const map = JSON.parse(readFileSync(path.join(repo, 'architecture/map.json'), 'utf8')) as {
      layers: { name: string; paths: string[]; imports: string[] }[];
    };
    const layer = (name: string) => map.layers.find((entry) => entry.name === name);
    expect(layer('model')?.paths).toEqual([`${CORE}/model`, `${CORE}/typescriptSupport.ts`]);
    expect(layer('bindings')?.paths).toEqual([`${CORE}/bindings`, `${CORE}/TSContext.ts`, `${CORE}/resolveProjectConfig.ts`, `${CORE}/analyzer/index.ts`]);
    expect(layer('bindings')?.imports).toEqual(['model', 'compiler', 'app', 'analyzer']);
    expect(layer('analyzer')?.imports).toEqual(['model', 'compiler']);

    const report = measure(repo);
    expect(report.unlayeredFiles).toEqual([]);
    expect(report.layerViolations).toEqual([]);
  });

  it('analyzer to context', () => {
    const context = `${CORE}/TSContext.ts`;
    const binding = `${CORE}/bindings/b.ts`;
    const toBinding = `${CORE}/analyzer/a.ts`;
    const toContext = `${CORE}/analyzer/c.ts`;
    const report = measure(
      makeRoot({
        [context]: 'export const TSContext = 1;\n',
        [binding]: 'export const b = 1;\n',
        [toBinding]: "import { b } from '../bindings/b';\nexport const a = b;\n",
        [toContext]: "import { TSContext } from '../TSContext';\nexport const c = TSContext;\n",
      }),
    );
    expect(report.layerViolations).toEqual([
      { from: toBinding, to: binding, rule: 'analyzer -> bindings' },
      { from: toContext, to: context, rule: 'analyzer -> bindings' },
    ]);
  });

  it('generator to context', () => {
    const context = `${CORE}/TSContext.ts`;
    const report = measure(
      makeRoot({
        [context]: 'export const TSContext = 1;\n',
        [GENERATOR]: "import { TSContext } from '../TSContext';\nexport const g = TSContext;\n",
      }),
    );
    expect(report.layerViolations).toEqual([{ from: GENERATOR, to: context, rule: 'generator -> bindings' }]);
  });

  it('an unlayered edge', () => {
    const orphan = `${CORE}/orphan.ts`;
    const other = `${CORE}/other.ts`;
    const report = measure(
      makeRoot({
        [GENERATOR]: 'export const g = 1;\n',
        [other]: 'export const other = 1;\n',
        [orphan]: "import { g } from './generator/g';\nimport { other } from './other';\nexport const o = [g, other];\n",
        [PARSER]: "import { o } from '../../orphan';\nexport const p = o;\n",
      }),
    );
    expect(report.layerViolations).toEqual([
      { from: PARSER, to: orphan, rule: 'analyzer -> unlayered' },
      { from: orphan, to: GENERATOR, rule: 'unlayered -> generator' },
      { from: orphan, to: other, rule: 'unlayered -> unlayered' },
    ]);
  });

  it('record states the rule', () => {
    const record = readFileSync(path.join(repo, 'contributing/adr/0001-core-layers.md'), 'utf8');
    const cells = (layer: string): string[] => record.split('\n').find((line) => line.startsWith(`| \`${layer}\``))?.split('|') ?? [];
    expect(cells('model')[2]).toContain(`${CORE}/typescriptSupport.ts`);
    for (const file of ['TSContext.ts', 'resolveProjectConfig.ts', 'analyzer/index.ts']) expect(cells('bindings')[2]).toContain(`${CORE}/${file}`);
    expect(cells('bindings')[3]).toContain('`analyzer`');
    expect(record).toContain('`<layer> -> unlayered`');
    expect(record).toContain('`unlayered -> <layer>`');
    expect(record).not.toContain('is no violation');
    expect(record).not.toContain('do not exist yet');
  });

  it('the decision record exists and names every layer of the map', () => {
    const map = JSON.parse(readFileSync(path.join(repo, 'architecture/map.json'), 'utf8')) as {
      record: string;
      layers: { name: string }[];
    };
    expect(map.record).toBe('contributing/adr/0001-core-layers.md');
    expect(existsSync(path.join(repo, map.record))).toBe(true);
    const record = readFileSync(path.join(repo, map.record), 'utf8');
    for (const layer of map.layers) expect(record).toContain(`\`${layer.name}\``);
    expect(checkRecord(repo)).toEqual([]);

    const names = map.layers.map((layer) => layer.name).filter((name) => name !== 'bindings');
    const missing = makeRoot({ [map.record]: names.map((name) => `The \`${name}\` layer.`).join('\n') });
    const messages = checkRecord(missing);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('bindings');

    expect(checkRecord(makeRoot({}))[0]).toContain(map.record);
  });

  it('--surface prints a known compiler member row', { timeout: SLOW }, () => {
    const root = makeRoot({});
    cpSync(path.join(fixtures, 'surface/packages'), path.join(root, 'packages'), { recursive: true });
    symlinkSync(path.join(repo, 'node_modules'), path.join(root, 'node_modules'), 'dir');
    const printed = execFileSync('node', [command, '--surface', root], { encoding: 'utf8' });
    expect(printed.split('\n')).toContain('analyzer Program getTypeChecker 1');
  });
});

/** A stored baseline entry of `file` and `name`: a function entry keeps its identity when its size moves down. */
type Sized = { readonly file: string; readonly name: string; readonly lines?: number; readonly parameters?: number };

/**
 * What a line adds to the ratchet, measured against the baseline of the base commit. A function is matched by file and name:
 * it may shrink and may stay, it may not grow, and a function that was not listed and now is, is new. The other lists have no
 * new entry; a stale entry is a gain and not reported.
 */
function entriesAddedTo(report: ArchitectureReport, base: ArchitectureReport): string[] {
  const added: string[] = [];
  const key = (entry: Sized): string => `${entry.file}\n${entry.name}`;
  for (const [list, field] of [['longFunctions', 'lines'], ['wideFunctions', 'parameters']] as const) {
    const stored = new Map<string, number>();
    for (const entry of base[list] as Sized[]) stored.set(key(entry), Math.max(entry[field] ?? 0, stored.get(key(entry)) ?? 0));
    for (const entry of report[list] as Sized[]) {
      const before = stored.get(key(entry));
      if (before === undefined) added.push(`new ${list}: ${entry.file} ${entry.name} (${entry[field]})`);
      else if ((entry[field] ?? 0) > before) added.push(`grown ${list}: ${entry.file} ${entry.name} (${before} -> ${entry[field]})`);
    }
  }
  const text = (entry: unknown): string => JSON.stringify(entry);
  // A cycle that lost a file (a file left it, or left the tree) is the same cycle, smaller: no new place to cycle through.
  const cycles = (base.importCycles as string[][]).map((cycle) => new Set(cycle));
  for (const cycle of report.importCycles as string[][]) {
    if (!cycles.some((known) => cycle.every((file) => known.has(file))) && !(base.importCycles as unknown[]).map(text).includes(text(cycle))) {
      added.push(`new importCycles: ${text(cycle)}`);
    }
  }
  for (const list of ['layerViolations', 'typescriptImports', 'unlayeredFiles'] as const) {
    const stored = new Set((base[list] as unknown[]).map(text));
    for (const entry of report[list] as unknown[]) if (!stored.has(text(entry))) added.push(`new ${list}: ${text(entry)}`);
  }
  return added;
}

describe('architecture ratchet of the syntax port', () => {
  it('the analyzer surface has no read of a syntax member', { timeout: SLOW }, () => {
    const mapping = JSON.parse(readFileSync(path.join(repo, 'architecture/compiler-port.json'), 'utf8')) as { rows: Record<string, string> };
    const syntaxRows = Object.entries(mapping.rows).filter(([, operation]) => operation.startsWith('syntax.'));
    // The check needs rows to look at: a mapping with no syntax row would pass whatever the tree holds.
    expect(syntaxRows.length).toBeGreaterThan(100);
    // A read the checker names under `Owner.member` and the mapping keys the same way.
    const surface = measure(repo).compilerSurface.analyzer as Record<string, Record<string, number>>;
    const reads = syntaxRows.flatMap(([member]) => {
      const [owner, name] = member.split('.') as [string, string];
      const count = surface[owner]?.[name] ?? 0;
      return count > 0 ? [`${member} x${count}`] : [];
    });
    expect(reads).toEqual([]);
  });

  it('the ratchet gains no entry against the base', { timeout: SLOW }, () => {
    const base = JSON.parse(readFileSync(path.join(fixtures, 'base-baseline.json'), 'utf8')) as ArchitectureReport;
    expect(base.globalCompilerReads).toBe(415);
    const report = measure(repo);
    // The helper sees a function that grew by one line, a function that was not listed, and a new import of typescript.
    const grown = { ...base, longFunctions: [...base.longFunctions.slice(1), { ...base.longFunctions[0], lines: (base.longFunctions[0]?.lines ?? 0) + 1 }] } as ArchitectureReport;
    expect(entriesAddedTo(grown, base)).toHaveLength(1);
    expect(entriesAddedTo({ ...base, wideFunctions: [...base.wideFunctions, { file: 'a.ts', name: 'f', parameters: 6 }] } as ArchitectureReport, base)).toHaveLength(1);
    expect(entriesAddedTo({ ...base, typescriptImports: [...base.typescriptImports, 'packages/core/src/analyzer/x.ts'] }, base)).toHaveLength(1);
    // A cycle that lost a file is not new. A cycle with a file the base cycle did not hold is.
    const [cycle = []] = base.importCycles as string[][];
    expect(entriesAddedTo({ ...base, importCycles: [cycle.slice(1)] } as ArchitectureReport, base)).toEqual([]);
    expect(entriesAddedTo({ ...base, importCycles: [[...cycle, 'packages/unplugin/src/extra.ts']] } as ArchitectureReport, base)).toHaveLength(1);
    expect(entriesAddedTo({ ...base, longFunctions: base.longFunctions.map((entry) => ({ ...entry, lines: entry.lines - 1 })) }, base)).toEqual([]);

    expect(entriesAddedTo(report, base)).toEqual([]);
    // The syntax reads that left the analyzer leave the global count too: 415 is not below 415.
    expect(report.globalCompilerReads).toBeLessThan(base.globalCompilerReads);
  });
});

describe('architecture ratchet of the generator input', () => {
  it('generator holds no compiler import', { timeout: SLOW }, () => {
    const report = measure(repo);
    const generator = (file: string): boolean => file.startsWith(`${CORE}/generator/`);
    expect(report.typescriptImports.filter(generator)).toEqual([]);
    expect(Object.keys(report.compilerSurface.generator ?? {})).toEqual([]);
  });

  it('generator imports no analyzer file', { timeout: SLOW }, () => {
    const report = measure(repo);
    expect(report.layerViolations.filter((violation) => violation.rule === 'generator -> analyzer')).toEqual([]);
  });
});

const ANALYZER = `${CORE}/analyzer`;

/** The `.ts` files of a folder, repo-relative, with `/`. */
function sourcesIn(directory: string): string[] {
  return readdirSync(path.join(repo, directory), { withFileTypes: true }).flatMap((entry) => {
    const relative = `${directory}/${entry.name}`;
    if (entry.isDirectory()) return sourcesIn(relative);
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts') ? [relative] : [];
  });
}

/** `TSContext.ts` read as a property, or taken out of `TSContext` by a destructuring, with the name of the function that holds it. */
function contextTsReads(text: string): { readonly line: number; readonly inside: string }[] {
  const source = ts.createSourceFile('analyzer.ts', text, ts.ScriptTarget.Latest, true);
  const found: { line: number; inside: string }[] = [];
  const isContext = (node: ts.Node | undefined): boolean => node !== undefined && ts.isIdentifier(node) && node.text === 'TSContext';
  const visit = (node: ts.Node, inside: string): void => {
    let name = inside;
    if (ts.isFunctionLike(node) && !ts.isTypeNode(node)) {
      const own = (node as { name?: ts.Node }).name;
      name = own !== undefined ? own.getText(source) : inside || '<anonymous>';
    }
    const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
    if (ts.isPropertyAccessExpression(node) && isContext(node.expression) && node.name.text === 'ts') found.push({ line, inside: name });
    if (
      ts.isVariableDeclaration(node)
      && ts.isObjectBindingPattern(node.name)
      && isContext(node.initializer)
      && node.name.elements.some((element) => (element.propertyName ?? element.name).getText(source) === 'ts')
    ) {
      found.push({ line, inside: name });
    }
    node.forEachChild((child) => visit(child, name));
  };
  visit(source, '');
  return found;
}

/** The analyzer files that may import `typescript`: the entries, whose public signature holds a compiler type, and the files of their errors. */
const PINNED_IMPORTS = [
  'Analyzer.ts',
  'snapshot.ts',
  'shared/markerProvenance.ts',
  'reservedNames.ts',
  'collectors/resolutionUsages.ts',
  'shared/TokenResolverService.ts',
  'errors/NeoTokenError.ts',
  'errors/registrationErrors.ts',
  'shared/plainFacts.ts',
].map((file) => `${ANALYZER}/${file}`);

/** True when a source names `programOf` in code. A comment does not count. */
function namesProgramOf(text: string): boolean {
  const file = ts.createSourceFile('analyzer.ts', text, ts.ScriptTarget.Latest, true);
  let found = false;
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && node.text === 'programOf') found = true;
    node.forEachChild(visit);
  };
  visit(file);
  return found;
}

describe('architecture ratchet of the semantics port', () => {
  it('the analyzer surface holds only deferred reads', { timeout: SLOW }, () => {
    const mapping = JSON.parse(readFileSync(path.join(repo, 'architecture/compiler-port.json'), 'utf8')) as { rows: Record<string, string> };
    const base = JSON.parse(readFileSync(path.join(repo, 'tests/ci/fixtures/compiler-port/surface-base.json'), 'utf8')) as Record<string, Record<string, number>>;
    const baseDeferred = Object.entries(base).flatMap(([owner, members]) => Object.keys(members).map((member) => `${owner}.${member}`)).filter((member) => mapping.rows[member] === 'deferred:#324');
    // The check needs rows to look at: a base with no deferred row would pass whatever the tree holds.
    expect(baseDeferred.length).toBe(18);

    const surface = measure(repo).compilerSurface.analyzer as Record<string, Record<string, number>>;
    const members = Object.entries(surface).flatMap(([owner, reads]) => Object.keys(reads).map((member) => `${owner}.${member}`));
    expect(members.length).toBeGreaterThan(0);
    // Every member that is read has a deferred row: the project configuration and the module resolution stay with the binding.
    expect(members.filter((member) => mapping.rows[member] !== 'deferred:#324')).toEqual([]);
    expect(members.length).toBeLessThanOrEqual(baseDeferred.length);
    // No checker, symbol, type, signature or flag owner is read.
    const owners = Object.keys(surface).filter((owner) => ['TypeChecker', 'Symbol', 'Type', 'Signature', 'SymbolFlags', 'TypeFlags', 'ObjectFlags', 'ElementFlags'].includes(owner));
    expect(owners).toEqual([]);
  });

  it('the analyzer reads the compiler only through the port', { timeout: SLOW }, () => {
    expect(measure(repo).compilerSurface.analyzer ?? {}).toEqual({});
    // `programOf` opens a view: no file of the analyzer names it in code.
    expect(sourcesIn(ANALYZER).filter((file) => namesProgramOf(readFileSync(path.join(repo, file), 'utf8')))).toEqual([]);
    expect(namesProgramOf("import { programOf as open } from '../compiler';")).toBe(true);
    expect(namesProgramOf('/** `programOf` */\nexport const k = 1;')).toBe(false);
    // The measure is not blind: the planted read of the surface fixture is counted.
    const planted = makeRoot({});
    cpSync(path.join(fixtures, 'surface/packages'), path.join(planted, 'packages'), { recursive: true });
    symlinkSync(path.join(repo, 'node_modules'), path.join(planted, 'node_modules'), 'dir');
    expect(measure(planted).compilerSurface.analyzer).toEqual({ Program: { getTypeChecker: 1 } });
  });

  it('the analyzer keeps only pinned imports and global reads', { timeout: SLOW }, () => {
    const report = measure(repo);
    const imports = report.typescriptImports.filter((file) => file.startsWith(`${ANALYZER}/`));
    expect(imports.filter((file) => !PINNED_IMPORTS.includes(file))).toEqual([]);
    expect(report.layerViolations).toEqual([]);
    expect(report.globalCompilerReads).toBeLessThanOrEqual(11);
    expect(report.ambientRootReads).toBe(0);

    // No file of the analyzer reads the compiler module: the step from a host program lives in the bindings.
    const reads = sourcesIn(ANALYZER).flatMap((file) => contextTsReads(readFileSync(path.join(repo, file), 'utf8')).map((read) => ({ file, ...read })));
    expect(reads).toEqual([]);
    // The reader sees both forms: the property and the destructuring.
    expect(contextTsReads('const { ts } = TSContext;\nconst k = TSContext.ts.sys;\nconst other = TSContext.syntax();').map((read) => read.line)).toEqual([1, 2]);
  });
});

const GENERATOR_DIR = `${CORE}/generator/`;

/** The files that may hold a call of `Generator` and are scanned: git-tracked sources of these folders. */
const GENERATOR_CALL_ROOTS = ['packages', 'tests', 'scripts'];
/**
 * Not scanned: this file, which writes the calls it looks for as text and as fixtures. A call is skipped when the line above it is
 * a `@ts-expect-error` directive: `pnpm typecheck` fails (TS2578) if that call compiles, so it is a proof that the compiler refuses it.
 */
const GENERATOR_CALL_SKIPPED = ['tests/ci/architecture.test.ts'];

/** `Generator`, or `<namespace>.Generator`. */
function isGeneratorName(expression: ts.Expression): boolean {
  return (ts.isIdentifier(expression) && expression.text === 'Generator')
    || (ts.isPropertyAccessExpression(expression) && expression.name.text === 'Generator');
}

/** Every `new Generator(` of a source text whose second argument is present and is not an object literal, as `line: text`. */
function positionalGeneratorCalls(file: string, text: string): string[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('.ts') ? ts.ScriptKind.TS : ts.ScriptKind.JS);
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    // `new Generator(` and `new module.Generator(`: the constructor of a namespace import is the same class.
    if (ts.isNewExpression(node) && isGeneratorName(node.expression)) {
      const second = node.arguments?.[1];
      const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
      const refusedByTheCompiler = (text.split('\n')[line - 2] ?? '').trim().startsWith('// @ts-expect-error');
      if (second !== undefined && !ts.isObjectLiteralExpression(second) && !refusedByTheCompiler) {
        found.push(`${file}:${line}: ${node.getText(source).split('\n')[0]}`);
      }
    }
    node.forEachChild(visit);
  };
  visit(source);
  return found;
}

describe('architecture ratchet of the generator options', () => {
  it('the generator holds no wide function', { timeout: SLOW }, () => {
    const wide = measure(repo).wideFunctions.filter((entry) => entry.file.startsWith(GENERATOR_DIR));
    expect(wide.map((entry) => `${entry.file} ${entry.name} ${entry.parameters}`)).toEqual([]);
  });

  it('no import cycle holds a generator file', { timeout: SLOW }, () => {
    const cycles = measure(repo).importCycles.filter((cycle) => cycle.some((file) => file.startsWith(GENERATOR_DIR)));
    expect(cycles).toEqual([]);
  });

  it('no call of Generator passes a positional option', { timeout: SLOW }, () => {
    const tracked = execFileSync('git', ['ls-files', '-z', '--', ...GENERATOR_CALL_ROOTS], { cwd: repo, encoding: 'utf8', maxBuffer: 1 << 26 })
      .split('\0')
      .filter((file) => /\.(ts|mjs)$/.test(file) && !GENERATOR_CALL_SKIPPED.includes(file));
    // The scan must reach the files that call the generator: a scan of nothing would find no call.
    expect(tracked.length).toBeGreaterThan(500);
    const offenders = tracked.flatMap((file) => positionalGeneratorCalls(file, readFileSync(path.join(repo, file), 'utf8')));
    expect(offenders).toEqual([]);
    // The reader sees a positional flag, an identifier and an expression on several lines, and takes an object literal or no option.
    const calls = [
      'new Generator(graph, true);',
      'new Generator(graph, flag);',
      'new Generator(\n  graph,\n  pick(a, b),\n);',
      'new Generator(graph, { debugHelpers: false });',
      'new Generator(graph);',
      'new core.Generator(graph, true);',
      '// @ts-expect-error a flag is refused',
      'new Generator(graph, false);',
    ].join('\n');
    expect(positionalGeneratorCalls('x.ts', calls).map((line) => line.split(':')[1])).toEqual(['1', '2', '3', '9']);
  });

  it('hosts not in typescriptImports', { timeout: SLOW }, () => {
    // #324: the CLI, the VS Code analysis and the marker filter read the compiler through the binding, type imports included.
    const hosts = [
      'packages/cli/src/index.ts',
      'packages/cli/src/tokensManifest.ts',
      'packages/core/src/TSContext.ts',
      'packages/core/src/resolveProjectConfig.ts',
      'packages/unplugin/src/index.ts',
      'packages/unplugin/src/markerUtils.ts',
      'packages/vscode-extension/src/analysis.ts',
    ];
    const measured = measure(repo).typescriptImports;
    expect(measured.filter((file) => hosts.includes(file))).toEqual([]);
    // The session leaves the list with the file transform plan: it reads no compiler type any more. The transform file keeps its import (#328).
    expect(measured).not.toContain('packages/unplugin/src/session.ts');
  });
});

describe('architecture ratchet of the bindings', () => {
  const ARRAY_READS = ['getSymbolAtLocation', 'getTypeAtLocation', 'getTypeOfSymbol'] as const;
  type Surface = Record<string, Record<string, Record<string, number>>>;
  const rowsOf = (surface: Surface): Record<string, number | undefined> =>
    Object.fromEntries(ARRAY_READS.map((member) => [member, surface.bindings?.TypeChecker?.[member]]));

  it('the measured bindings surface holds one call site per array read', { timeout: SLOW }, () => {
    const measured = measure(repo).compilerSurface as Surface;
    expect(rowsOf(measured)).toEqual({ getSymbolAtLocation: 1, getTypeAtLocation: 1, getTypeOfSymbol: 1 });
  });

  it('the stored bindings surface equals the measured one with one site per array read', { timeout: SLOW }, () => {
    const stored = (JSON.parse(readFileSync(path.join(repo, 'architecture/baseline.json'), 'utf8')) as { compilerSurface: Surface }).compilerSurface;
    expect(rowsOf(stored)).toEqual({ getSymbolAtLocation: 1, getTypeAtLocation: 1, getTypeOfSymbol: 1 });
    expect(stored).toEqual(measure(repo).compilerSurface);
  });
});

/** The lines of a source text, one per argument. */
const source = (...lines: string[]): string => `${lines.join('\n')}\n`;

describe('architecture ratchet of the run-time loads', () => {
  const load = (name: string): string => `${CORE}/generator/${name}.ts`;

  it('lists each run-time load of typescript and check fails on it', () => {
    const base = { [load('clean')]: 'export const clean = 1;\n' };
    const loads = {
      [load('required')]: source("export const k = require('typescript');"),
      [load('sub')]: source("export const k = require('typescript/sync');"),
      [load('direct')]: source("import { createRequire } from 'node:module';", "export const k = createRequire(import.meta.url)('typescript');"),
      [load('held')]: source(
        "import { createRequire } from 'node:module';",
        'export function read(file: string) {',
        '  const own = createRequire(file);',
        "  return own('typescript/ast');",
        '}',
      ),
    };
    const added = measure(makeRoot({ ...base, ...loads }));
    expect(added.typescriptImports).toEqual(Object.keys(loads).sort());
    const messages = check(added, measure(makeRoot(base)));
    expect(messages).toHaveLength(4);
    for (const file of Object.keys(loads)) expect(messages.filter((message) => message.includes(file))).toHaveLength(1);
  });

  it('follows an alias and a namespace of createRequire', () => {
    const loads = {
      [load('alias-direct')]: source("import { createRequire as r } from 'node:module';", "export const k = r(import.meta.url)('typescript');"),
      [load('alias-held')]: source("import { createRequire as r } from 'module';", 'const own = r(import.meta.url);', "export const k = own('typescript');"),
      [load('namespace')]: source("import * as m from 'module';", "export const k = m.createRequire(import.meta.url)('typescript');"),
      [load('default')]: source("import m from 'node:module';", 'const own = m.createRequire(import.meta.url);', "export const k = own('typescript/fs');"),
    };
    expect(measure(makeRoot(loads)).typescriptImports).toEqual(Object.keys(loads).sort());
  });

  it('lists a require, no look-alike call, allowed file or layer edge', () => {
    const required = load('required');
    const report = measure(
      makeRoot({
        [required]: source("export const k = require('typescript');"),
        // Allowed by the map.
        [`${CORE}/bindings/b.ts`]: source("export const k = require('typescript');"),
        'packages/lsp/src/h.ts': source("export const k = require('typescript');"),
        // No load: a call of another name, a resolution, a `createRequire` of an object that is no module, a name of another file.
        'packages/cli/src/doctor.ts': source('declare function findInstalled(name: string, cwd: string): string;', "export const k = findInstalled('typescript', '.');"),
        [load('resolved')]: source("export const k = require.resolve('typescript');"),
        [load('other')]: source('declare const other: { createRequire(file: string): (name: string) => unknown };', "export const k = other.createRequire('f')('typescript');"),
        [load('holder')]: source("import { createRequire } from 'node:module';", 'export const own = createRequire(import.meta.url);'),
        [load('stranger')]: source('declare function own(name: string): unknown;', "export const k = own('typescript');"),
        // Relative loads that would be two layer violations and a cycle if they were edges.
        [load('c1')]: source("export const one = require('./c2');", "export const p = require('../analyzer/parsers/p');"),
        [load('c2')]: source("export const two = require('./c1');"),
        [PARSER]: 'export const p = 1;\n',
      }),
    );
    expect(report.typescriptImports).toEqual([required]);
    expect(report.layerViolations).toEqual([]);
    expect(report.importCycles).toEqual([]);
  });

  it('counts each destructured read of the compiler', () => {
    const measured = measure(
      makeRoot({
        [`${CORE}/TSContext.ts`]: 'export class TSContext { static ts = 1; static projectRoot = ""; }\n',
        [`${CORE}/analyzer/a.ts`]: source(
          "import { TSContext } from '../TSContext';",
          'export const { ts } = TSContext;',
          'export const { ts: compiler, projectRoot } = TSContext;',
          'const other = { ts: 1 };',
          'export const { ts: unrelated } = other;',
        ),
        [`${CORE}/analyzer/b.ts`]: source(
          "import { TSContext as C } from '../TSContext';",
          'let ts: number;',
          'let compiler: number;',
          'let projectRoot: string;',
          'export const { ts: aliased } = C;',
          '({ ts } = C);',
          '({ ts: compiler } = C);',
          '({ projectRoot } = C);',
        ),
        [`${CORE}/analyzer/c.ts`]: source("import { TSContext } from '../TSContext';", 'export const { projectRoot } = TSContext;'),
      }),
    );
    expect(measured.globalCompilerReads).toBe(5);
    expect(measured.ambientRootReads).toBe(0);
  });

  it('names the old loader of the extension and not its file of the tree', { timeout: SLOW }, () => {
    const extension = 'packages/vscode-extension/src/compilerChoice.ts';
    const oldLoader = source(
      "import { createRequire } from 'node:module';",
      "import * as path from 'node:path';",
      'export function workspaceTypeScript(workspaceRoot: string) {',
      "  const load = createRequire(path.join(workspaceRoot, 'package.json'));",
      "  return [load('typescript'), load('typescript/sync'), load('typescript/ast'), load('typescript/ast/is'), load('typescript/fs')];",
      '}',
    );
    expect(measure(makeRoot({ [extension]: oldLoader })).typescriptImports).toEqual([extension]);

    const map = JSON.parse(readFileSync(path.join(repo, 'architecture/map.json'), 'utf8')) as { typescript: { allowed: string[] } };
    expect(map.typescript.allowed.filter((place) => extension === place || extension.startsWith(`${place}/`))).toEqual([]);
    const report = measure(repo);
    expect(report.typescriptImports).not.toContain(extension);
    // It reads the version without a typed member of the compiler: no row is added to the stored surface.
    expect(report.compilerSurface['vscode-extension']).toBeUndefined();
  });

  it('the decision record and the head of the ratchet say the two new forms', () => {
    const record = readFileSync(path.join(repo, 'contributing/adr/0001-core-layers.md'), 'utf8');
    const measured = record.slice(record.indexOf('## How it is measured'), record.indexOf('## The ratchet'));
    const ratchet = readFileSync(path.join(repo, 'scripts/ci/lib/architecture.mjs'), 'utf8');
    const head = ratchet.slice(0, ratchet.indexOf('\nimport ')).replaceAll('\n//', '');
    for (const [name, text] of [['record', measured.replaceAll('\n', ' ')], ['head', head]] as const) {
      for (const said of [/createRequire/, /`require`/, /destructur/i, /typescript rule only/, /other form/i, /computed specifier/, /reflective read/i]) {
        expect(text.replaceAll(/\s+/g, ' '), name).toMatch(said);
      }
    }
  });
});
