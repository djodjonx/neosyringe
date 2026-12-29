import { execFileSync, spawnSync } from 'node:child_process';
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
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as ratchetLibrary from '../../scripts/ci/lib/architecture.mjs';
import { type ArchitectureReport, check, checkRecord, directTypescriptImports, measure } from '../../scripts/ci/lib/architecture.mjs';
import type { NodeRef, Syntax } from '../../packages/core/src/compiler';
import { TSContext } from '../../packages/core/src/TSContext';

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
// long-files A1 architecture ratchet of the long files::lists a file of 901 lines, not one of 900 or an empty one, with or without a last newline
// long-files A1 architecture ratchet of the long files::lists long files of every package sorted by file, no test and no declaration file
// long-files A2 architecture ratchet of the long files::check names a new long file, and a grown or shrunk one as new and stale
// long-files A3 architecture ratchet of the long files::the repo holds no long file and the stored baseline says so
// long-files A4 architecture ratchet of the long files::the record and the types name the long files measure
// long-files A6 architecture ratchet of the long files::the plain facts mirrors cite no line of the parser or the generator
// layers-record A1 architecture ratchet of the record and the tests::the record tables list the entries and the layers of the map
// layers-record A2 architecture ratchet of the record and the tests::checkRecord gives one named message per difference with the map
// layers-record A3 architecture ratchet of the record and the tests::the command fails on a record that misses an entry of the map
// layers-record A4 architecture ratchet of the record and the tests::the record states what a test may import from another package
// layers-record A5 architecture ratchet of the record and the tests::the record states when a test may assert on source text
// layers-record A6 architecture ratchet of the record and the tests::measure counts each test file that imports another package source by path
// layers-record A7 architecture ratchet of the record and the tests::check fails on a test import count that differs in either direction
// layers-record A8 architecture ratchet of the record and the tests::the stored test imports are the measured ones of the repo
// layers-record A9 architecture ratchet of the record and the tests::the record, the types and the library head say how test imports are measured
//
// #488 A1 architecture ratchet::lists compiler types taken by re-export or alias
// #488 A2 architecture ratchet::lists no port, holder or outside importer
// #488 A3 architecture ratchet::counts compiler type helper calls
// #488 A4 architecture ratchet::check fails on a helper cast count off by one
// #488 A5 architecture ratchet::the baseline holds re-export importers and helper casts
// #488 A6 architecture ratchet::direct importers are told apart
// #488 A7 architecture ratchet::the analyzer caps helper casts
// #488 A8 architecture ratchet::the docs say the compiler type rules
//
// A temp root holds `architecture/map.json` (a copy of the real one) and the sources a test writes. `measure(root)`
// reads `<root>/architecture/map.json` and scans `<root>/packages/*/src/**/*.ts`.

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const command = path.join(repo, 'scripts/ci/architecture.mjs');
const fixtures = path.join(repo, 'tests/ci/fixtures/architecture');
const SLOW = 180_000;

/** Freezes a value and all it holds: a test that changes the shared report throws. */
function deepFreeze<T>(value: T): T {
  if (typeof value !== 'object' || value === null) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}

/** The measure of the repo, run once for the file: the tests change temp roots only. */
let repoReport: ArchitectureReport;

beforeAll(() => {
  repoReport = deepFreeze(measure(repo));
}, SLOW);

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

const FACTS = `${CORE}/analyzer/shared/facts.ts`;
const READS = `${CORE}/analyzer/shared/reads.ts`;

/** A module that names the compiler: its namespace, an alias, a union and one port type. */
const FACTS_SOURCE = [
  "import type * as ts from 'typescript';",
  'export type { ts };',
  'export type CompilerNode = ts.Node;',
  'export type MaybeNode = CompilerNode | undefined;',
  'export interface PortNode { readonly id: number }',
  'export type Label = string;',
].join('\n');

/** Two helpers found by shape, and two functions that are none: no type parameter asserted. */
const READS_SOURCE = [
  'export function child<T extends object = object>(node: unknown): T | undefined { return node as T | undefined; }',
  'export function parent<T extends object = object>(node: unknown): T | undefined { return node as T | undefined; }',
  'export const items = <T,>(node: unknown): readonly T[] => node as readonly T[];',
  'export function keep<T>(node: T): T { return node; }',
  'export function text<T>(node: unknown): string { return node as string; }',
].join('\n');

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
    expect(baseline.globalCompilerReads).toBe(0);
    expect(baseline.ambientRootReads).toBe(0);

    const printed = execFileSync('node', [command, '--json'], { cwd: repo, encoding: 'utf8', maxBuffer: 1 << 26 });
    expect(printed).toBe(stored);
    expect(printed).toBe(`${JSON.stringify(JSON.parse(printed), null, 2)}\n`);
  });

  it('an unchanged tree has no message', { timeout: SLOW }, () => {
    const measured = repoReport;
    // A measure that finds nothing would equal an empty baseline: the tree has known entries.
    expect(measured.typescriptImports.length).toBeGreaterThan(0);
    expect(measured.globalCompilerReads).toBe(0);
    expect(measured.unlayeredFiles).toEqual([]);
    expect(check(measured, readBaseline())).toEqual([]);
  });

  it('no global compiler read is left', { timeout: SLOW }, () => {
    expect(repoReport.globalCompilerReads).toBe(0);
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

    const report = repoReport;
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

    // The record without the row of one layer. Its prose still names the layer: the row is what counts.
    const withoutRow = record.split('\n').filter((line) => !line.startsWith('| `bindings`')).join('\n');
    const missing = makeRoot({ [map.record]: withoutRow });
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

  it('lists compiler types taken by re-export or alias', () => {
    const at = (name: string): string => `${CORE}/analyzer/${name}.ts`;
    const base = { [FACTS]: FACTS_SOURCE, [at('none')]: 'export const none = 1;\n' };
    const baseReport = measure(makeRoot(base));
    expect(baseReport.typescriptImports).toEqual([FACTS]);

    const one = { ...base, [at('one')]: "import type { CompilerNode } from './shared/facts';\nexport let a: CompilerNode;\n" };
    expect(measure(makeRoot(one)).typescriptImports).toEqual([at('one'), FACTS]);
    const two = { ...one, [at('two')]: "import type { ts } from './shared/facts';\nexport let b: ts.Node;\n" };
    const messages = check(measure(makeRoot(two)), measure(makeRoot(one)));
    expect(messages).toEqual([`new typescriptImports: ${at('two')}`]);

    const takers = {
      [at('renamed')]: "export type { CompilerNode as Renamed, ts as compiler } from './shared/facts';\n",
      [at('chained')]: "import type { Renamed } from './renamed';\nexport let c: Renamed;\n",
      [at('chainedNamespace')]: "import type { compiler } from './renamed';\nexport let d: compiler.Node;\n",
      [at('barrel')]: "export * from './shared/facts';\n",
      [at('starred')]: "import type { MaybeNode } from './barrel';\nexport let e: MaybeNode;\n",
      [at('typeOnly')]: "import { type MaybeNode } from './shared/facts';\nexport let f: MaybeNode;\n",
      [at('namespaced')]: "import type * as facts from './shared/facts';\nexport let g: facts.CompilerNode;\n",
      [at('namespacedCompiler')]: "import * as facts from './shared/facts';\nexport let h: facts.ts.Node;\n",
      [at('importType')]: "export let i: import('./shared/facts').CompilerNode;\n",
      [at('direct')]: "export type { Node as Direct } from 'typescript';\n",
      [at('ofDirect')]: "import type { Direct } from './direct';\nexport let j: Direct;\n",
      [at('local')]: "import type { ts } from './shared/facts';\ntype Own = ts.Node | string;\nexport type { Own };\n",
      [at('ofLocal')]: "import type { Own } from './local';\nexport let k: Own;\n",
      // A type and a value of one name, in both orders.
      [at('twins')]: source(
        "import type * as ts from 'typescript';",
        'export type Kind = ts.SyntaxKind;',
        'export const Kind = { a: 1 };',
        'export const Flags = { b: 2 };',
        'export type Flags = ts.NodeFlags;',
      ),
      [at('ofTypeFirst')]: "import type { Kind } from './twins';\nexport let l: Kind;\n",
      [at('ofValueFirst')]: "import type { Flags } from './twins';\nexport let m: Flags;\n",
      [at('everything')]: "export * from 'typescript';\n",
      [at('wrapper')]: "export * from './everything';\n",
      [at('ofEverything')]: "import type { Node } from './wrapper';\nexport let n: Node;\n",
    };
    const listed = measure(makeRoot({ ...base, ...takers })).typescriptImports;
    // A bare `export *` names nothing, unless it is one of `typescript` itself.
    const named = Object.keys(takers).filter((file) => file !== at('barrel') && file !== at('wrapper'));
    expect(listed).toEqual([FACTS, ...named].sort());
  });

  it('lists no port, holder or outside importer', () => {
    const at = (name: string): string => `${CORE}/analyzer/${name}.ts`;
    const holders = [
      "import type * as ts from 'typescript';",
      'export type Held = { node: ts.Node };',
      'export type Reader = (node: ts.Node) => void;',
      'export interface Holder { node: ts.Node }',
      'export type Many = ts.Node[];',
      'export type HeldOrNot = Held | Reader | Holder | undefined;',
    ].join('\n');
    const report = measure(
      makeRoot({
        [FACTS]: FACTS_SOURCE,
        // It names the compiler itself, so it is listed; what it exports only holds a compiler type.
        [at('holders')]: holders,
        [at('taker')]: "import type { CompilerNode } from './shared/facts';\nexport let a: CompilerNode;\n",
        [at('port')]: "import type { PortNode } from './shared/facts';\nexport let b: PortNode;\n",
        [at('other')]: "import type { Label } from './shared/facts';\nexport let c: Label;\n",
        [at('namespacedPort')]: "import type * as facts from './shared/facts';\nexport let d: facts.PortNode;\n",
        [at('importTypePort')]: "export let e: import('./shared/facts').PortNode;\n",
        [at('held')]: "import type { Held, Reader, Holder, Many, HeldOrNot } from './holders';\nexport let f: [Held, Reader, Holder, Many, HeldOrNot];\n",
        [`${CORE}/generator/outside.ts`]: "import type { CompilerNode } from '../analyzer/shared/facts';\nexport let g: CompilerNode;\n",
        'packages/unplugin/src/outside.ts': "export type { CompilerNode } from '../../core/src/analyzer/shared/facts';\n",
        // A port type through a barrel that also has all of `typescript`, at the same level and one module deeper.
        [at('ports')]: 'export interface Port { readonly id: number }\n',
        [at('bar')]: "export * from './ports';\nexport * from 'typescript';\n",
        [at('throughBar')]: "import type { Port } from './bar';\nexport let h: Port;\n",
        [at('everything')]: "export * from 'typescript';\n",
        [at('outer')]: "export * from './everything';\nexport * from './ports';\n",
        [at('throughOuter')]: "import type { Port } from './outer';\nexport let i: Port;\n",
      }),
    );
    // `bar` and `everything` import `typescript` themselves.
    expect(report.typescriptImports).toEqual([at('bar'), at('everything'), at('holders'), FACTS, at('taker')].sort());
  });

  it('counts compiler type helper calls', () => {
    const caller = `${CORE}/analyzer/caller.ts`;
    const base = { [FACTS]: FACTS_SOURCE, [READS]: READS_SOURCE };
    // Three helpers assert to their type parameter: they are the three plain casts.
    expect(castsOf(measure(makeRoot(base)))).toEqual({ analyzer: 4, analyzerHelpers: 0 });

    const calls = source(
      "import type { ts, CompilerNode, PortNode } from './shared/facts';",
      "import { child, keep, text } from './shared/reads';",
      'declare const n: unknown;',
      'export const a = child<ts.Node>(n);',
      'export const b = child<CompilerNode>(n);',
      'export const c = child<PortNode>(n);',
      'export const d = child(n);',
      'export const e = keep<ts.Node>(n as never);',
      'export const f = text<ts.Node>(n);',
    );
    expect(castsOf(measure(makeRoot({ ...base, [caller]: calls })))?.analyzerHelpers).toBe(2);

    const others = source(
      "import type { ts } from './shared/facts';",
      "import { items, parent as parentOf } from './shared/reads';",
      "import * as reads from './shared/reads';",
      'declare const n: unknown;',
      'type Named = ts.Identifier | ts.StringLiteral;',
      'export const g = items<ts.Node>(n);',
      'export const h = parentOf<Named>(n);',
      "export const i = reads.child<import('typescript').Node>(n);",
      'function narrow<U>(value: unknown): U { return <U>value; }',
      'export const j = narrow<ts.Node>(n);',
    );
    const report = measure(
      makeRoot({
        ...base,
        [caller]: calls,
        [`${CORE}/analyzer/others.ts`]: others,
        [`${CORE}/bindings/b.ts`]: source(
          "import type * as ts from 'typescript';",
          "import { child } from '../analyzer/shared/reads';",
          'export const k = child<ts.Node>(1);',
        ),
      }),
    );
    expect(castsOf(report)).toEqual({ analyzer: 6, analyzerHelpers: 6 });
  });

  it('check fails on a helper cast count off by one', () => {
    const tree = (count: number): Record<string, string> => ({
      [FACTS]: FACTS_SOURCE,
      [READS]: READS_SOURCE,
      [PARSER]: source(
        "import type { CompilerNode } from '../shared/facts';",
        "import { child } from '../shared/reads';",
        ...Array.from({ length: count }, (_, index) => `export const c${index} = child<CompilerNode>(${index});`),
      ),
    });
    const stored = measure(makeRoot(tree(2)));
    expect(castsOf(stored)).toEqual({ analyzer: 4, analyzerHelpers: 2 });
    expect(check(measure(makeRoot(tree(2))), stored)).toEqual([]);
    expect(check(measure(makeRoot(tree(3))), stored)).toContain('casts.analyzerHelpers: stored 2, measured 3');
    expect(check(measure(makeRoot(tree(1))), stored)).toContain('casts.analyzerHelpers: stored 2, measured 1');
  });

  it('the baseline holds re-export importers and helper casts', { timeout: SLOW }, () => {
    const stored = readBaseline();
    // Both name a compiler type through the aliases of `plainFacts.ts` only.
    expect(stored.typescriptImports).toContain(`${CORE}/analyzer/compilerTable.ts`);
    expect(stored.typescriptImports).toContain(`${CORE}/analyzer/tokensManifestEntries.ts`);
    const measured = repoReport;
    expect(stored.typescriptImports).toEqual(measured.typescriptImports);
    expect(castsOf(stored)).toHaveProperty('analyzerHelpers', expect.any(Number));
    expect(castsOf(stored)).toEqual(castsOf(measured));
  });

  it('direct importers are told apart', { timeout: SLOW }, () => {
    const direct = Reflect.get(ratchetLibrary, 'directTypescriptImports') as ((root: string) => string[]) | undefined;
    expect(direct).toBeTypeOf('function');
    const taker = `${CORE}/analyzer/taker.ts`;
    const loader = `${CORE}/generator/loader.ts`;
    const root = makeRoot({
      [FACTS]: FACTS_SOURCE,
      [taker]: "import type { CompilerNode } from './shared/facts';\nexport let a: CompilerNode;\n",
      [loader]: "export const k = require('typescript');\n",
      [`${CORE}/bindings/b.ts`]: "import * as ts from 'typescript';\nexport const v = ts.version;\n",
    });
    expect(direct?.(root)).toEqual([FACTS, loader]);
    expect(measure(root).typescriptImports).toEqual([FACTS, taker, loader].sort());

    // The repository: the direct importers of the analyzer stay the pinned ones, the others reach a type through them.
    const pinned = direct?.(repo).filter((file) => file.startsWith(`${ANALYZER}/`)) ?? [];
    expect(pinned).toContain(`${ANALYZER}/shared/plainFacts.ts`);
    expect(pinned.filter((file) => !PINNED_IMPORTS.includes(file))).toEqual([]);
    expect(repoReport.typescriptImports).not.toEqual(direct?.(repo));
  });

  it('the analyzer caps helper casts', { timeout: SLOW }, () => {
    for (const report of [repoReport, readBaseline()]) {
      expect(castsOf(report)).toHaveProperty('analyzerHelpers', expect.any(Number));
      expect(castsOf(report)?.analyzerHelpers).toBeLessThanOrEqual(HELPER_CAP);
    }
  });

  it('the docs say the compiler type rules', () => {
    const read = (file: string): string => readFileSync(path.join(repo, file), 'utf8');
    const prose = (text: string): string => text.replace(/^\s*(?:\/\/|\/?\*+\/?)/gm, '').replace(/\s+/g, ' ');
    const record = read('contributing/adr/0001-core-layers.md');
    const library = read('scripts/ci/lib/architecture.mjs');
    const texts = {
      head: prose(library.slice(0, library.indexOf('\nimport '))),
      types: prose(read('scripts/ci/lib/architecture.d.mts')),
      record: prose(record.slice(record.indexOf('## How it is measured'), record.indexOf('## The ratchet'))),
    };
    for (const [name, text] of Object.entries(texts)) {
      expect(text, name).toContain('names a compiler type through another module');
      expect(text, name).toContain('`casts.analyzerHelpers`');
      expect(text, name).toContain('asserts to its own type parameter');
      expect(text, name).toMatch(/Not seen[^.]*only holds a compiler type/);
    }
  });
});

/** The helper casts measured when the counter was added (#488). It only goes down. */
const HELPER_CAP = 171;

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
    const surface = (repoReport.compilerSurface.analyzer ?? {}) as Record<string, Record<string, number>>;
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
    const report = repoReport;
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

    // The base predates the re-export rule: the guard reads the direct importers.
    const direct = directTypescriptImports(repo);
    expect(entriesAddedTo({ ...report, typescriptImports: report.typescriptImports.filter((file) => direct.includes(file)) }, base)).toEqual([]);
    // The syntax reads that left the analyzer leave the global count too: 415 is not below 415.
    expect(report.globalCompilerReads).toBeLessThan(base.globalCompilerReads);
  });
});

describe('architecture ratchet of the generator input', () => {
  it('generator holds no compiler import', { timeout: SLOW }, () => {
    const report = repoReport;
    const generator = (file: string): boolean => file.startsWith(`${CORE}/generator/`);
    expect(report.typescriptImports.filter(generator)).toEqual([]);
    expect(Object.keys(report.compilerSurface.generator ?? {})).toEqual([]);
  });

  it('generator imports no analyzer file', { timeout: SLOW }, () => {
    const report = repoReport;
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
  it('the analyzer reads the compiler only through the port', { timeout: SLOW }, () => {
    expect(repoReport.compilerSurface.analyzer ?? {}).toEqual({});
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
    const report = repoReport;
    const imports = directTypescriptImports(repo).filter((file) => file.startsWith(`${ANALYZER}/`));
    expect(imports.filter((file) => !PINNED_IMPORTS.includes(file))).toEqual([]);
    expect(report.layerViolations).toEqual([]);
    expect(report.globalCompilerReads).toBe(0);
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
    const wide = repoReport.wideFunctions.filter((entry) => entry.file.startsWith(GENERATOR_DIR));
    expect(wide.map((entry) => `${entry.file} ${entry.name} ${entry.parameters}`)).toEqual([]);
  });

  it('no import cycle holds a generator file', { timeout: SLOW }, () => {
    const cycles = repoReport.importCycles.filter((cycle) => cycle.some((file) => file.startsWith(GENERATOR_DIR)));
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
    const measured = repoReport.typescriptImports;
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
    const measured = repoReport.compilerSurface as Surface;
    expect(rowsOf(measured)).toEqual({ getSymbolAtLocation: 1, getTypeAtLocation: 1, getTypeOfSymbol: 1 });
  });

  it('the stored bindings surface equals the measured one with one site per array read', { timeout: SLOW }, () => {
    const stored = (JSON.parse(readFileSync(path.join(repo, 'architecture/baseline.json'), 'utf8')) as { compilerSurface: Surface }).compilerSurface;
    expect(rowsOf(stored)).toEqual({ getSymbolAtLocation: 1, getTypeAtLocation: 1, getTypeOfSymbol: 1 });
    expect(stored).toEqual(repoReport.compilerSurface);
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
    const report = repoReport;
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

/** The lines of the files of the `analyzer` layer: `analyzer/index.ts` is in the `bindings` layer of the map. */
function analyzerLayer(): [string, string][] {
  return sourcesIn(ANALYZER)
    .filter((file) => file !== `${ANALYZER}/index.ts`)
    .map((file) => [file, readFileSync(path.join(repo, file), 'utf8')]);
}

type Assertion = ts.AsExpression | ts.TypeAssertion;

/** `x as T` or `<T>x`, `T` not `const`. */
function isAssertion(node: ts.Node): node is Assertion {
  if (!ts.isAsExpression(node) && !ts.isTypeAssertionExpression(node)) return false;
  const { type } = node;
  return !(ts.isTypeReferenceNode(type) && ts.isIdentifier(type.typeName) && type.typeName.text === 'const');
}

function parse(file: string, text: string): ts.SourceFile {
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
}

function walk(node: ts.Node, visit: (node: ts.Node) => void): void {
  visit(node);
  node.forEachChild((child) => walk(child, visit));
}

function lineOf(node: ts.Node): number {
  const source = node.getSourceFile();
  return source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
}

const SOURCE_FILE_TYPES = ['SourceFile', 'CompilerSourceFile', 'SourceFileRef'];

/** True when a type names a source file, alone or inside an array, a union or a type argument. */
function namesSourceFile(type: ts.TypeNode): boolean {
  let found = false;
  walk(type, (node) => {
    const name = ts.isTypeReferenceNode(node) ? node.typeName : ts.isImportTypeNode(node) ? node.qualifier : undefined;
    if (name && SOURCE_FILE_TYPES.includes(ts.isQualifiedName(name) ? name.right.text : name.text)) found = true;
  });
  return found;
}

/** `file:line` of each assertion whose type names a source file. */
function sourceFileAssertions(file: string, text: string): string[] {
  const found: string[] = [];
  walk(parse(file, text), (node) => {
    if (isAssertion(node) && namesSourceFile(node.type)) found.push(`${file}:${lineOf(node)}`);
  });
  return found;
}

const KIND_TESTS = new Set(['is', 'isIn', 'isKind', 'kindOf']);

/** The operand of a call of a kind test: the first argument of `syntax.is(x, ..)`, the second of `isKind(syntax, x, ..)`. */
function kindOperand(node: ts.Node): ts.Expression | undefined {
  if (!ts.isCallExpression(node)) return undefined;
  const callee = node.expression;
  if (ts.isPropertyAccessExpression(callee)) return KIND_TESTS.has(callee.name.text) ? node.arguments[0] : undefined;
  return ts.isIdentifier(callee) && KIND_TESTS.has(callee.text) ? node.arguments[1] : undefined;
}

function holdsKindTest(root: ts.Node): boolean {
  let found = false;
  walk(root, (node) => {
    if (kindOperand(node)) found = true;
  });
  return found;
}

/** `<list>.filter(..)` or `<list>.find(..)` whose callback makes a kind test. */
function isByKind(node: ts.Node): boolean {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return false;
  const [callback] = node.arguments;
  return ['filter', 'find'].includes(node.expression.name.text) && callback !== undefined && holdsKindTest(callback);
}

function calleeName(call: ts.CallExpression): string | undefined {
  const callee = call.expression;
  if (ts.isPropertyAccessExpression(callee)) return callee.name.text;
  return ts.isIdentifier(callee) ? callee.text : undefined;
}

/** The names of the functions and methods of these sources that answer a type predicate. */
function predicateNames(sources: readonly ts.SourceFile[]): Set<string> {
  const names = new Set<string>();
  for (const source of sources) {
    walk(source, (node) => {
      if (!ts.isFunctionDeclaration(node) && !ts.isMethodDeclaration(node)) return;
      if (node.name && node.type && ts.isTypePredicateNode(node.type)) names.add(node.name.getText(source));
    });
  }
  return names;
}

/** The text of an expression without the parentheses and `!` around it. */
function bare(expression: ts.Expression): string {
  let current = expression;
  while (ts.isParenthesizedExpression(current) || ts.isNonNullExpression(current)) current = current.expression;
  return current.getText().replace(/\s+/g, ' ');
}

/** The functions that hold a node, the innermost first. */
function functionsAround(node: ts.Node): ts.FunctionLikeDeclaration[] {
  const found: ts.FunctionLikeDeclaration[] = [];
  for (let current = node.parent; current; current = current.parent) {
    if (ts.isFunctionLike(current) && !ts.isTypeNode(current)) found.push(current as ts.FunctionLikeDeclaration);
  }
  return found;
}

/** The nodes of a function, without the ones of the functions it holds. */
function ownNodes(root: ts.Node, visit: (node: ts.Node) => void): void {
  root.forEachChild((child) => {
    visit(child);
    if (!ts.isFunctionLike(child) || ts.isTypeNode(child)) ownNodes(child, visit);
  });
}

/** What a function tests by kind: the operands of its own tests, and the names it declares from a list filtered by kind. */
function testedIn(scope: ts.Node, predicates: ReadonlySet<string>): Set<string> {
  const tested = new Set<string>();
  ownNodes(scope, (node) => {
    const operand = kindOperand(node);
    if (operand) tested.add(bare(operand));
    if (ts.isCallExpression(node) && predicates.has(calleeName(node) ?? '')) {
      for (const argument of node.arguments) tested.add(bare(argument));
    }
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      let byKind = false;
      walk(node.initializer, (inner) => {
        if (isByKind(inner)) byKind = true;
      });
      if (byKind) tested.add(node.name.text);
    }
  });
  return tested;
}

/** The names of the arrays a function fills under a kind test. */
function filledByKind(scope: ts.Node): Set<string> {
  const names = new Set<string>();
  walk(scope, (node) => {
    if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression) || node.expression.name.text !== 'push') return;
    for (let current: ts.Node = node; current !== scope; current = current.parent) {
      if (ts.isIfStatement(current) && holdsKindTest(current.expression)) names.add(bare(node.expression.expression));
    }
  });
  return names;
}

/** True when `operand` is an element of one of `arrays`: `list[i]`, or the variable of a `for (const x of list)` around it. */
function isElementOf(operand: ts.Expression, arrays: ReadonlySet<string>): boolean {
  if (ts.isElementAccessExpression(operand)) return arrays.has(bare(operand.expression));
  for (let current: ts.Node = operand; current.parent; current = current.parent) {
    if (!ts.isForOfStatement(current) || !ts.isVariableDeclarationList(current.initializer)) continue;
    const [declared] = current.initializer.declarations;
    if (declared?.name.getText() === bare(operand) && arrays.has(bare(current.expression))) return true;
  }
  return false;
}

/** `file:line` of each assertion that follows a kind test of its operand. */
function castsAfterKindTest(files: readonly (readonly [string, string])[]): string[] {
  const sources = files.map(([file, text]) => parse(file, text));
  const predicates = predicateNames(sources);
  const found: string[] = [];
  for (const source of sources) {
    walk(source, (node) => {
      if (!isAssertion(node)) return;
      const operand = node.expression;
      const scopes = functionsAround(node);
      const outermost = scopes.at(-1) ?? source;
      if (
        isByKind(operand)
        || scopes.some((scope) => testedIn(scope, predicates).has(bare(operand)))
        || isElementOf(operand, filledByKind(outermost))
      ) {
        found.push(`${source.fileName}:${lineOf(node)}`);
      }
    });
  }
  return found;
}

/**
 * The diagnostics of one file of `tests/ci` holding `lines`, as `line: message`. The file is held in memory; its imports are read
 * from the tree.
 */
function diagnosticsOf(lines: readonly string[]): string[] {
  const name = path.join(repo, 'tests/ci/in-memory-snippet.ts').replaceAll('\\', '/');
  const options: ts.CompilerOptions = {
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    types: [],
  };
  const host = ts.createCompilerHost(options, true);
  const { getSourceFile, fileExists } = host;
  host.fileExists = (file) => file === name || fileExists(file);
  host.getSourceFile = (file, version) =>
    file === name ? ts.createSourceFile(file, lines.join('\n'), version, true) : getSourceFile(file, version);
  const program = ts.createProgram([name], options, host);
  const source = program.getSourceFile(name);
  return [...program.getSyntacticDiagnostics(source), ...program.getSemanticDiagnostics(source)].map((diagnostic) => {
    const line = source?.getLineAndCharacterOfPosition(diagnostic.start ?? 0).line ?? 0;
    return `${line + 1}: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ')}`;
  });
}

/** The line numbers of diagnostics, each one once. */
const linesOf = (diagnostics: readonly string[]): number[] => [...new Set(diagnostics.map((text) => Number(text.split(':')[0])))];

const EQUALS = 'type Equals<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;';

/** The cast count of a report, read by name: a report that holds none answers `undefined`, and the assertion on it fails. */
function castsOf(report: ArchitectureReport): { analyzer?: number; analyzerHelpers?: number } | undefined {
  return Reflect.get(report, 'casts') as { analyzer?: number; analyzerHelpers?: number } | undefined;
}

describe('architecture ratchet of the analyzer casts', () => {
  const casts = (count: number): string => source(...Array.from({ length: count }, (_, index) => `export const c${index} = ${index} as number;`));

  it('casts.analyzer counts analyzer assertions only', () => {
    expect(castsOf(measure(makeRoot({ [PARSER]: 'export const p = 1;\n' })))).toEqual({ analyzer: 0, analyzerHelpers: 0 });
    const counted = source(
      'declare const x: unknown;',
      'export const a = x as string;',
      'export const b = <string>x;',
      'export const c = (x as object) as string;',
      'export const d = ((x as string));',
      'export const e = [1] as const;',
      'export const f = <const>[1];',
      'export const g = x satisfies unknown;',
      'export const h = x!;',
    );
    const report = measure(
      makeRoot({
        [PARSER]: counted,
        [`${CORE}/analyzer/q.test.ts`]: casts(1),
        [`${CORE}/analyzer/index.ts`]: casts(1),
        [`${CORE}/bindings/b.ts`]: casts(1),
        'packages/lsp/src/h.ts': casts(1),
      }),
    );
    // One in `a` and in `b`, two in `c`, one in `d`.
    expect(castsOf(report)).toEqual({ analyzer: 5, analyzerHelpers: 0 });
  });

  it('check fails on a cast count off by one', () => {
    const stored = measure(makeRoot({ [PARSER]: casts(2) }));
    expect(castsOf(stored)).toEqual({ analyzer: 2, analyzerHelpers: 0 });
    expect(check(measure(makeRoot({ [PARSER]: casts(2) })), stored)).toEqual([]);
    expect(check(measure(makeRoot({ [PARSER]: casts(3) })), stored)).toEqual(['casts.analyzer: stored 2, measured 3']);
    expect(check(measure(makeRoot({ [PARSER]: casts(1) })), stored)).toEqual(['casts.analyzer: stored 2, measured 1']);
  });

  it('record and head name the cast count', { timeout: SLOW }, () => {
    const record = readFileSync(path.join(repo, 'contributing/adr/0001-core-layers.md'), 'utf8');
    expect(record.slice(record.indexOf('## How it is measured'), record.indexOf('## The ratchet'))).toContain('`casts.analyzer`');
    const ratchet = readFileSync(path.join(repo, 'scripts/ci/lib/architecture.mjs'), 'utf8');
    expect(ratchet.slice(0, ratchet.indexOf('\nimport '))).toContain('casts.analyzer');
    expect(readFileSync(path.join(repo, 'scripts/ci/lib/architecture.d.mts'), 'utf8')).toMatch(/casts: \{ analyzer: number; analyzerHelpers: number \}/);
    expect(castsOf(readBaseline())).toEqual(castsOf(repoReport));
  });

  it('no assertion names a source file type', () => {
    const planted = source(
      'export const a = x as ts.SourceFile;',
      'export const b = <SourceFileRef>x;',
      'export const c = x as ts.SourceFile[];',
      'export const d = x as CompilerSourceFile | undefined;',
      'export const e = x as readonly import("typescript").SourceFile[];',
      'export const f = x as ts.Node;',
    );
    expect(sourceFileAssertions('p.ts', planted)).toEqual(['p.ts:1', 'p.ts:2', 'p.ts:3', 'p.ts:4', 'p.ts:5']);
    expect(analyzerLayer().flatMap(([file, text]) => sourceFileAssertions(file, text))).toEqual([]);
  });

  it('no assertion follows a kind test', () => {
    const planted = source(
      "function a(s: S, x: N) { if (s.is(x, 'Identifier')) return x as I; }",
      "function b(s: S, x: N) { return s.isIn(x, 'Expression') ? <E>x : undefined; }",
      "function c(s: S, x: N) { if (!isKind(s, x, 'Identifier')) return; return x as I; }",
      "function d(s: S, x: N) { if (s.kindOf(x) === 'Identifier') return x as I; }",
      "function e(s: S, xs: N[]) { return xs.filter((m) => s.is(m, 'Constructor')) as C[]; }",
      "function f(s: S, xs: N[]) { const d = xs.find((m) => s.is(m, 'ClassDeclaration')); return d as C; }",
      'class K { isUse(x: N): x is C { return true; } g(x: N) { if (this.isUse(x)) return x as C; } }',
      "function h(s: S, ns: N[]) { const found: N[] = []; ns.forEach((n) => { if (isKind(s, n, 'CallExpression')) found.push(n); }); for (const call of found) use(call as C); }",
      "function i(s: S, x: N, y: N) { if (s.is(x, 'Identifier')) return y as I; return x; }",
      'function j(x: N) { return x as I; }',
      'function k(xs: N[]) { return xs.filter((m) => m !== undefined) as C[]; }',
    );
    expect(castsAfterKindTest([['p.ts', planted]])).toEqual([1, 2, 3, 4, 5, 6, 7, 8].map((line) => `p.ts:${line}`));
    expect(castsAfterKindTest(analyzerLayer())).toEqual([]);
  });

  it('every kind maps to its own node type', { timeout: SLOW }, async () => {
    const good = [
      "import type * as ts from 'typescript';",
      "import { isIn, isKind, type NodeOfGroup, type NodeOfKind } from '../../packages/core/src/analyzer/shared/nodeKinds';",
      "import type { NodeRef, Syntax } from '../../packages/core/src/compiler';",
      EQUALS,
      'type WrongKinds<M> = { [K in keyof M]: K extends keyof typeof ts.SyntaxKind ? M[K] extends { readonly kind: infer Got } ? Equals<Got, (typeof ts.SyntaxKind)[K]> extends true ? never : K : K : K }[keyof M];',
      'type Groups = { Expression: ts.Expression; StringLiteralLike: ts.StringLiteralLike; BreakOrContinueStatement: ts.BreakOrContinueStatement };',
      'type WrongGroups<M> = { [G in keyof M]: G extends keyof Groups ? Equals<M[G], Groups[G]> extends true ? never : G : G }[keyof M];',
      'export const kinds: never[] = [] as WrongKinds<NodeOfKind>[];',
      'export const groups: never[] = [] as WrongGroups<NodeOfGroup>[];',
      "export const someKind: 'Identifier' extends keyof NodeOfKind ? true : false = true;",
      "export const someGroup: 'Expression' extends keyof NodeOfGroup ? true : false = true;",
      'export function narrows(syntax: Syntax, node: NodeRef) {',
      "  if (isKind(syntax, node, 'Identifier')) { const identifier: ts.Identifier = node; return identifier; }",
      "  if (isIn(syntax, node, 'Expression')) { const expression: ts.Expression = node; return expression; }",
      '  return undefined;',
      '}',
    ];
    expect(diagnosticsOf(good)).toEqual([]);
    const wrong = [
      'export const planted: never[] = [] as WrongKinds<{ Identifier: ts.CallExpression }>[];',
      "export function wrongPair(syntax: Syntax, node: NodeRef) { if (isKind(syntax, node, 'Identifier')) { const call: ts.CallExpression = node; return call; } return undefined; }",
      "export const writtenPair = (syntax: Syntax, node: NodeRef) => isKind<ts.CallExpression>(syntax, node, 'Identifier');",
    ];
    expect(linesOf(diagnosticsOf([...good, ...wrong]))).toEqual(wrong.map((_, index) => good.length + index + 1));

    const module = path.join(repo, ANALYZER, 'shared/nodeKinds.ts');
    const { isKind } = (await import(/* @vite-ignore */ module)) as { isKind(syntax: Syntax, node: NodeRef | undefined, kind: string): boolean };
    const syntax = TSContext.syntax();
    const statement = ts.createSourceFile('probe.ts', 'value;', ts.ScriptTarget.Latest, true).statements[0] as ts.ExpressionStatement;
    expect(isKind(syntax, statement.expression, 'Identifier')).toBe(true);
    expect(isKind(syntax, statement.expression, 'CallExpression')).toBe(false);
    expect(isKind(syntax, undefined, 'Identifier')).toBe(false);
  });

  it('the analyzer holds at most 35 casts', { timeout: SLOW }, () => {
    for (const report of [repoReport, readBaseline()]) {
      expect(castsOf(report)).toEqual({ analyzer: expect.any(Number), analyzerHelpers: expect.any(Number) });
      expect(castsOf(report)?.analyzer).toBeLessThanOrEqual(35);
    }
  });

  it('the public entry keeps its classic types', { timeout: SLOW }, () => {
    const core = '../../packages/core/src';
    const imports = [
      "import type * as ts from 'typescript';",
      `import { Analyzer, NeoTokenError, TokenResolverService, UnsupportedContainerShapeError, collectResolutionUsages, collectTokenEntries, formatUnsupportedMarker, reservedNamesOf, resolveNeoMarker, snapshotFor, unresolvedMarkerCall, type AnalysisContext, type AnalysisError, type DependencyGraph } from '${core}/analyzer/index';`,
      `import type { AnalysisResult } from '${core}/analyzer/types';`,
      `import type { ResolutionUsage } from '${core}/analyzer/collectors/resolutionUsages';`,
      `import type { NeoTokenErrorCode } from '${core}/analyzer/errors/NeoTokenError';`,
      `import type { ILogger } from '${core}/analyzer/shared/Logger';`,
      `import type { NeoMarkerName, NeoMarkerResolution } from '${core}/analyzer/shared/markerProvenance';`,
      `import type { TokenResolverOptions } from '${core}/analyzer/shared/TokenResolverService';`,
      `import type { CompilerTable } from '${core}/analyzer/compilerTable';`,
      `import type { ProjectSnapshot } from '${core}/analyzer/snapshot';`,
      `import type { ParseFile } from '${core}/analyzer/tokensManifestEntries';`,
      `import type { NodeRef, ProgramView, Semantics, SourceFileRef, SymbolRef, Syntax, TypeRef } from '${core}/compiler';`,
      `import type { TokenManifestEntry } from '${core}/model/tokensManifest';`,
      EQUALS,
      'type Options = Partial<TokenResolverOptions>;',
      'type Service = TokenResolverService;',
      "type Config = ReturnType<Analyzer['extractForFile']>['configs'] extends Map<string, infer C> ? C : never;",
    ];
    const pins: [string, string][] = [
      ['ConstructorParameters<typeof Analyzer>', '[program: ts.Program | ProgramView, context: AnalysisContext]'],
      ['keyof Analyzer', "'compilerTable' | 'extract' | 'extractAll' | 'extractAllErrors' | 'extractForFile'"],
      ["Analyzer['compilerTable']", '() => CompilerTable'],
      ["Analyzer['extract']", '() => DependencyGraph'],
      ["Analyzer['extractAll']", '() => DependencyGraph[]'],
      ["Analyzer['extractAllErrors']", '() => AnalysisError[]'],
      ["Analyzer['extractForFile']", '(fileName: string) => AnalysisResult'],
      ['ConstructorParameters<typeof TokenResolverService>', '[checker: ts.TypeChecker | Semantics, root: string, logger?: ILogger, options?: Options]'],
      ["(typeof TokenResolverService)['of']", '(semantics: Semantics, root: string, logger?: ILogger, options?: Options) => Service'],
      ['keyof Service', "'claim' | 'describeType' | 'resolveToInitializer' | 'isUseInterfaceCall' | 'isUsePropertyCall' | 'extractInterfaceTokenId' | 'extractPropertyTokenId' | 'getPropertyTokenId' | 'getTypeId' | 'getTypeIdFromConstructor' | 'resolveTokenId' | 'getHashedTokenIdFromType' | 'resolveSymbol'"],
      ["Service['claim']", '(id: string, descriptor: string) => void'],
      ["Service['describeType']", '(type: TypeRef) => string'],
      ["Service['resolveToInitializer']", '(node: ts.Expression) => ts.Expression | undefined'],
      ["Service['isUseInterfaceCall']", '(node: ts.Expression | undefined) => node is ts.CallExpression'],
      ["Service['isUsePropertyCall']", '(node: ts.Expression | undefined) => node is ts.CallExpression'],
      ["Service['extractInterfaceTokenId']", '(node: ts.CallExpression) => string'],
      ["Service['extractPropertyTokenId']", '(node: ts.CallExpression) => string'],
      ["Service['getPropertyTokenId']", '(classType: TypeRef, paramName: string) => string'],
      ["Service['getTypeId']", '(type: TypeRef) => string'],
      ["Service['getTypeIdFromConstructor']", '(type: TypeRef, at?: ts.Node) => string'],
      ["Service['resolveTokenId']", '(tokenNode: ts.Expression) => string | null'],
      ["Service['getHashedTokenIdFromType']", '(type: TypeRef) => string'],
      ["Service['resolveSymbol']", '(symbol: SymbolRef) => SymbolRef'],
      ['ConstructorParameters<typeof UnsupportedContainerShapeError>', '[message: string, node: ts.Node, sourceFile: ts.SourceFile, syntax?: Syntax]'],
      ["Pick<UnsupportedContainerShapeError, 'fileName' | 'line' | 'character' | 'endOffset'>", '{ readonly fileName: string; readonly line: number; readonly character: number; readonly endOffset: number }'],
      ['typeof collectResolutionUsages', '(sourceFile: ts.SourceFile, checker: ts.TypeChecker, context: AnalysisContext) => ResolutionUsage[]'],
      ['typeof collectTokenEntries', '(source: ts.Program | ProgramView, packageRoot: string, root: string, parse?: ParseFile) => TokenManifestEntry[]'],
      ['typeof formatUnsupportedMarker', '(node: NodeRef, syntax?: Syntax) => string'],
      ['typeof reservedNamesOf', '(sourceFile: ts.SourceFile, checker: ts.TypeChecker, around?: readonly number[]) => Set<string>'],
      ['typeof resolveNeoMarker', '(checker: ts.TypeChecker, node: ts.Node) => NeoMarkerResolution'],
      ['typeof snapshotFor', '(source: ts.Program | ProgramView, context: AnalysisContext) => ProjectSnapshot'],
      ['typeof unresolvedMarkerCall', '(checker: ts.TypeChecker, sourceFile: ts.SourceFile, program: ts.Program) => { call: ts.CallExpression; specifier: ts.StringLiteral; marker: NeoMarkerName } | undefined'],
      ['ConstructorParameters<typeof NeoTokenError>', '[code: NeoTokenErrorCode, message: string, at?: { reason: string; node?: ts.Node }]'],
      ["NeoTokenError['code']", 'NeoTokenErrorCode'],
      ["NeoTokenError['reason']", 'string | undefined'],
      ["NeoTokenError['node']", 'ts.Node | undefined'],
      // The one public type that changed: a config names its file by the handle of the port.
      ["Config['sourceFile']", 'SourceFileRef'],
    ];
    const checks = pins.map(([actual, expected], index) => `export const pin${index}: Equals<${actual}, ${expected}> = true;`);
    const failed = diagnosticsOf([...imports, ...checks]).map((text) => checks[Number(text.split(':')[0]) - imports.length - 1] ?? text);
    expect(failed).toEqual([]);
    // The comparison is not blind: a type that only extends the expected one is refused.
    const control = 'export const control: Equals<ts.Identifier, ts.Expression> = true;';
    expect(linesOf(diagnosticsOf([...imports, control]))).toEqual([imports.length + 1]);
  });
});

/** A source of `lines` lines, with a newline after the last one unless `open`. */
function fileOf(lines: number, open = false): string {
  const text = 'void 0;\n'.repeat(lines);
  return open ? text.slice(0, -1) : text;
}

describe('architecture ratchet of the long files', () => {
  it('lists a file of 901 lines, not one of 900 or an empty one, with or without a last newline', () => {
    const report = measure(
      makeRoot({
        [`${CORE}/generator/at.ts`]: fileOf(900),
        [`${CORE}/generator/at-open.ts`]: fileOf(900, true),
        [`${CORE}/generator/empty.ts`]: '',
        [`${CORE}/generator/over.ts`]: fileOf(901),
        [`${CORE}/generator/over-open.ts`]: fileOf(901, true),
      }),
    );
    expect(report.longFiles).toEqual([
      { file: `${CORE}/generator/over-open.ts`, lines: 901 },
      { file: `${CORE}/generator/over.ts`, lines: 901 },
    ]);
  });

  it('lists long files of every package sorted by file, no test and no declaration file', () => {
    const report = measure(
      makeRoot({
        'packages/unplugin/src/u.ts': fileOf(901),
        [`${CORE}/generator/g.ts`]: fileOf(950),
        'packages/lsp/src/deep/l.ts': fileOf(902),
        [`${CORE}/generator/g.test.ts`]: fileOf(901),
        'packages/lsp/src/types.d.ts': 'export {};\n'.repeat(901),
      }),
    );
    expect(report.longFiles).toEqual([
      { file: `${CORE}/generator/g.ts`, lines: 950 },
      { file: 'packages/lsp/src/deep/l.ts', lines: 902 },
      { file: 'packages/unplugin/src/u.ts', lines: 901 },
    ]);
  });

  it('check names a new long file, and a grown or shrunk one as new and stale', () => {
    const first = `${CORE}/generator/first.ts`;
    const second = `${CORE}/generator/second.ts`;
    const measured = (files: Record<string, string>) => measure(makeRoot(files));
    const added = (file: string, lines: number) => `new longFiles: ${file} (${lines} lines)`;
    const stale = (file: string, lines: number) => `stale longFiles: ${file} (${lines} lines), remove it from architecture/baseline.json`;
    const at901 = measured({ [first]: fileOf(901) });
    const at902 = measured({ [first]: fileOf(902) });

    expect(check(measured({ [first]: fileOf(901) }), at901)).toEqual([]);
    expect(check(measured({ [first]: fileOf(901), [second]: fileOf(901) }), at901)).toEqual([added(second, 901)]);
    expect(check(at902, at901)).toEqual([added(first, 902), stale(first, 901)]);
    expect(check(at901, at902)).toEqual([added(first, 901), stale(first, 902)]);
    // At the limit the file leaves the list: only the stored entry is left over.
    expect(check(measured({ [first]: fileOf(900) }), at901)).toEqual([stale(first, 901)]);
  });

  it('the repo holds no long file and the stored baseline says so', { timeout: SLOW }, () => {
    expect(repoReport.longFiles).toEqual([]);
    expect(readBaseline().longFiles).toEqual([]);
  });

  it('the record and the types name the long files measure', () => {
    const record = readFileSync(path.join(repo, 'contributing/adr/0001-core-layers.md'), 'utf8');
    expect(record).toMatch(/^- `longFiles`: .*\b900 lines\b/m);
    const types = readFileSync(path.join(repo, 'scripts/ci/lib/architecture.d.mts'), 'utf8');
    expect(types).toMatch(/export interface LongFile \{\s+file: string;\s+lines: number;\s+\}/);
    expect(types).toContain('longFiles: LongFile[];');
  });

  it('the plain facts mirrors cite no line of the parser or the generator', () => {
    const helper = readFileSync(path.join(repo, 'packages/core/tests/helpers/plainFacts.ts'), 'utf8');
    const loadEffect = readFileSync(path.join(repo, 'packages/core/tests/analyzer/plain-facts/loadEffect.test.ts'), 'utf8');
    for (const text of [helper, loadEffect]) expect(text).not.toMatch(/(InjectionParser|Generator)\.ts:\d/);
    expect(loadEffect).toContain('analyzer/shared/plainFacts.ts` `LoadEffect`');
    for (const holder of [
      'analyzer/shared/plainFacts.ts` `LoadEffect`',
      'analyzer/shared/plainFacts.ts` `declaredNameOf`',
      'analyzer/parsers/InjectionParser.ts` `originOf`',
    ]) {
      expect(helper).toContain(holder);
    }
  });
});

describe('architecture ratchet of the package boundaries', () => {
  it('a path import into another package is one layer violation', () => {
    const panel = 'packages/vscode-extension/src/panel.ts';
    const ui = 'packages/ui/src';
    const inner = `${CORE}/generator/inner.ts`;
    const entry = `${CORE}/generator/index.ts`;
    const report = measure(
      makeRoot({
        [`${ui}/html.ts`]: 'export const a = 1;\n',
        [`${ui}/types.ts`]: 'export type B = number;\n',
        [`${ui}/lazy.ts`]: 'export const l = 1;\n',
        [entry]: 'export const e = 1;\n',
        [inner]: 'export const i = 1;\n',
        'packages/vscode-extension/src/other.ts': 'export const o = 1;\n',
        [panel]: source(
          "import { a } from '../../ui/src/html';",
          "export * from '../../ui/src/html.js';",
          "import type { B } from '../../ui/src/types';",
          "export const lazy = () => import('../../ui/src/lazy');",
          // Not scanned: the path alone says it is another package.
          "import d from '../../ui/dist/index.js';",
          // A public file of core by path is this rule; a file that is not public keeps the host rule alone.
          "import { e } from '../../core/src/generator/index';",
          "import { i } from '../../core/src/generator/inner';",
          // No violation: by name, inside the package, and out of `packages/`.
          "import { named } from '@djodjonx/neosyringe-ui';",
          "import { o } from './other';",
          "import { again } from '../src/other';",
          "import { helper } from '../../../tests/helper';",
          "import { outside } from '../../../../outside';",
          'export const all = [a, d, e, i, named, o, again, helper, outside] as B[];',
        ),
        // Core has its own layer rules inside the package, and this one outside it.
        [GENERATOR]: source("import { a } from '../../../ui/src/html';", 'export const g = a;'),
      }),
    );
    const byPath = (from: string, to: string) => ({ from, to, rule: 'package -> package by path' });
    expect(report.layerViolations).toEqual([
      byPath(GENERATOR, `${ui}/html.ts`),
      byPath(panel, entry),
      { from: panel, to: inner, rule: 'host -> core internals' },
      byPath(panel, 'packages/ui/dist/index.js'),
      byPath(panel, `${ui}/html.ts`),
      byPath(panel, `${ui}/lazy.ts`),
      byPath(panel, `${ui}/types.ts`),
    ]);
  });

  it('the tree and the stored baseline hold no import cycle', { timeout: SLOW }, () => {
    expect(repoReport.importCycles).toEqual([]);
    expect(readBaseline().importCycles).toEqual([]);
  });

  it('the extension imports the UI package by its name only', () => {
    const specifiers = sourcesIn('packages/vscode-extension/src').flatMap((file) =>
      ts.preProcessFile(readFileSync(path.join(repo, file), 'utf8'), true, true).importedFiles.map(({ fileName }) =>
        fileName.startsWith('.') ? path.posix.join(path.posix.dirname(file), fileName) : fileName,
      ),
    );
    const ofUi = specifiers.filter((specifier) => specifier.startsWith('@djodjonx/neosyringe-ui') || specifier.startsWith('packages/ui/'));
    expect([...new Set(ofUi)]).toEqual(['@djodjonx/neosyringe-ui']);

    // Without the flag the host bundle keeps the analyzer and TypeScript (`bundle.test.ts`). No new public sub-path.
    const manifest = JSON.parse(readFileSync(path.join(repo, 'packages/ui/package.json'), 'utf8')) as {
      sideEffects?: unknown;
      exports: Record<string, unknown>;
    };
    expect(manifest.sideEffects).toBe(false);
    expect(Object.keys(manifest.exports)).toEqual(['.', './serialize']);
  });

  it('the decision record names the path rule', () => {
    const record = readFileSync(path.join(repo, 'contributing/adr/0001-core-layers.md'), 'utf8');
    const [decision = '', measured = ''] = record.split('## How it is measured');
    const rule = '`package -> package by path`';
    expect(decision).toContain(rule);
    expect(measured).toContain(rule);
  });
});

const RECORD = 'contributing/adr/0001-core-layers.md';

type Layer = { readonly name: string; readonly paths: string[]; readonly imports: string[] };

function readRepo(file: string): string {
  return readFileSync(path.join(repo, file), 'utf8');
}

function readLayersMap(): { layers: Layer[]; hosts: { corePublic: Record<string, string> } } {
  return JSON.parse(readRepo('architecture/map.json'));
}

/** The body rows of the table of a markdown text that starts with the line `header`, each as its trimmed cells. */
function tableOf(text: string, header: string): string[][] {
  const lines = text.split('\n');
  const start = lines.indexOf(header);
  if (start === -1) return [];
  const rows: string[][] = [];
  for (let at = start + 2; lines[at]?.startsWith('|'); at += 1) rows.push(lines[at].split('|').slice(1, -1).map((cell) => cell.trim()));
  return rows;
}

const codeSpans = (cell = ''): string[] => [...cell.matchAll(/`([^`]+)`/g)].map((match) => match[1] as string).sort();

/** The text under a `## ` heading of the record, on one line. Empty when there is no such heading. */
function sectionOf(record: string, heading: string): string {
  const found = record.split('\n## ').find((part) => part.startsWith(`${heading}\n`)) ?? '';
  return found.replaceAll(/\s+/g, ' ');
}

const ticks = (values: readonly string[]): string => values.map((value) => `\`${value}\``).join(', ');
const entryRow = (entry: string, file: string): string => `| \`${entry}\` | \`${file}\` |`;
const layerRow = (name: string, paths: readonly string[], imports: readonly string[]): string =>
  `| \`${name}\` | ${ticks(paths)} | ${imports.length > 0 ? ticks(imports) : 'nothing in core'} |`;
const recordOf = (entries: readonly string[], layers: readonly string[]): string =>
  ['| Entry | File |', '|---|---|', ...entries, '', '| Layer | Folder | May import |', '|---|---|---|', ...layers, ''].join('\n');

/** A test source that imports `specifier` for its effect. */
const importing = (specifier: string): string => `import '${specifier}';\n`;

/** The test import counts of a report, read by name: a report that holds none answers `undefined`, and the assertion on it fails. */
function testImportsOf(report: ArchitectureReport): unknown {
  return Reflect.get(report, 'testImports');
}

describe('architecture ratchet of the record and the tests', () => {
  it('the record tables list the entries and the layers of the map', () => {
    const map = readLayersMap();
    const record = readRepo(RECORD);

    const entries = tableOf(record, '| Entry | File |').map(([entry, file]) => [...codeSpans(entry), ...codeSpans(file)]);
    expect(entries.sort()).toEqual(Object.entries(map.hosts.corePublic).sort());

    const layers = tableOf(record, '| Layer | Folder | May import |').map(([name, paths, imports]) => ({
      name: codeSpans(name)[0],
      paths: codeSpans(paths),
      imports: codeSpans(imports),
    }));
    expect(layers).toEqual(map.layers.map((layer) => ({ name: layer.name, paths: [...layer.paths].sort(), imports: [...layer.imports].sort() })));
    // The prose does not list some of the entries beside the table.
    expect(record).not.toContain('`/context`, `/generator`');
  });

  it('checkRecord gives one named message per difference with the map', () => {
    const map = readLayersMap();
    const entries = Object.entries(map.hosts.corePublic).map(([entry, file]) => entryRow(entry, file));
    const layers = map.layers.map((layer) => layerRow(layer.name, layer.paths, layer.imports));
    const messagesOf = (record: string): string[] => checkRecord(makeRoot({ [RECORD]: record }));
    const said = (text: string): string[] => [`decision record ${RECORD}: ${text}`];
    const replaced = (rows: readonly string[], start: string, row?: string): string[] =>
      rows.flatMap((line) => (line.startsWith(`| \`${start}\``) ? (row === undefined ? [] : [row]) : [line]));
    const app = map.layers.find((layer) => layer.name === 'app') as Layer;
    const appFile = map.hosts.corePublic.app as string;

    expect(messagesOf(readRepo(RECORD))).toEqual([]);
    expect(messagesOf(recordOf(entries, layers))).toEqual([]);
    // The order of the paths and of the imports of a row does not count.
    const bindings = map.layers.find((layer) => layer.name === 'bindings') as Layer;
    const reordered = layerRow('bindings', [...bindings.paths].reverse(), [...bindings.imports].reverse());
    expect(messagesOf(recordOf([...entries].reverse(), replaced(layers, 'bindings', reordered)))).toEqual([]);

    expect(messagesOf(recordOf(replaced(entries, 'app'), layers))).toEqual(said('the entry app of the map has no row'));
    expect(messagesOf(recordOf([...entries, entryRow('extra', appFile)], layers))).toEqual(said('the map has no entry extra'));
    expect(messagesOf(recordOf(replaced(entries, 'app', entryRow('app', 'packages/core/src/app/other.ts')), layers))).toEqual(
      said(`entry app: file packages/core/src/app/other.ts, the map says ${appFile}`),
    );
    // A wrong row followed by a right one is not hidden by it.
    expect(messagesOf(recordOf([entryRow('app', appFile), ...entries], layers))).toEqual(said('the entry app has a second row'));

    expect(messagesOf(recordOf(entries, replaced(layers, 'app')))).toEqual(said('the layer app of the map has no row'));
    expect(messagesOf(recordOf(entries, [...layers, layerRow('extra', ['packages/core/src/extra'], [])]))).toEqual(
      said('the map has no layer extra'),
    );
    expect(messagesOf(recordOf(entries, replaced(layers, 'app', layerRow('app', ['packages/core/src/other'], app.imports))))).toEqual(
      said('layer app: paths packages/core/src/other, the map says packages/core/src/app'),
    );
    expect(messagesOf(recordOf(entries, replaced(layers, 'compiler', layerRow('compiler', ['packages/core/src/compiler'], []))))).toEqual(
      said('layer compiler: imports none, the map says model'),
    );
    expect(messagesOf(recordOf(entries, [...layers, layerRow('app', app.paths, app.imports)]))).toEqual(said('the layer app has a second row'));

    // No table at all: every entry and every layer is missing.
    expect(messagesOf('# empty\n')).toHaveLength(entries.length + layers.length);
  });

  it('the command fails on a record that misses an entry of the map', { timeout: SLOW }, () => {
    const run = (record: string) => {
      const root = makeRoot({ [RECORD]: record });
      writeFileSync(path.join(root, 'architecture/baseline.json'), JSON.stringify(measure(root)));
      return spawnSync('node', [command, root], { encoding: 'utf8' });
    };
    const record = readRepo(RECORD);
    expect(run(record)).toMatchObject({ status: 0, stderr: '' });

    const failed = run(record.split('\n').filter((line) => !line.startsWith('| `context` |')).join('\n'));
    expect(failed.stderr).toBe(`decision record ${RECORD}: the entry context of the map has no row\n`);
    expect(failed.status).toBe(1);
  });

  // The record is the only holder of the rule: no behaviour test and no measure can say that it is written.
  it('the record states what a test may import from another package', () => {
    const rule = sectionOf(readRepo(RECORD), 'Tests');
    expect(rule).toContain('A test imports from another package its public entries only, by name.');
    expect(rule).toContain('`@djodjonx/neosyringe-core/testing` is an entry for tests only: the package exports it, the map does not list it');
    expect(rule).toContain('A mock redirect of a public name to the source file of that same name is allowed');
    expect(rule).toContain("A path import of another package's `src` is not allowed");
    expect(rule).toContain('counted (`testImports`) and only go down');
  });

  // The record is the only holder of the rule: no behaviour test and no measure can say that it is written.
  it('the record states when a test may assert on source text', () => {
    const rule = sectionOf(readRepo(RECORD), 'Tests');
    expect(rule).toContain('A test asserts on source text only when it is the only guard of the fact');
    expect(rule).toContain('no behaviour test and no measure of the ratchet can hold it');
    expect(rule).toContain('The test says so in a comment.');
    expect(rule).toContain('The structural tests of `tests/ci` that are the only guard stay');
  });

  it('measure counts each test file that imports another package source by path', () => {
    const ui = '../../ui/src';
    const cli = 'packages/cli/tests';
    const lsp = 'packages/lsp/tests';
    const mock = (name: string, file: string, how = 'mock'): string => `vi.${how}('${name}', () => import('${file}'));\n`;
    const counted: Record<string, string> = {
      [`${cli}/static.ts`]: importing(`${ui}/html`),
      [`${cli}/type.ts`]: `import type { A } from '${ui}/html';\n`,
      [`${cli}/export-from.ts`]: `export * from '${ui}/html.js';\n`,
      [`${cli}/require.ts`]: `import a = require('${ui}/html');\n`,
      [`${cli}/dynamic.ts`]: `export const a = () => import('${ui}/html');\n`,
      [`${cli}/import-type.ts`]: `export type A = import('${ui}/html').A;\n`,
      [`${cli}/view.tsx`]: importing(`${ui}/html`),
      [`${cli}/module.mts`]: importing(`${ui}/html`),
      [`${cli}/common.cts`]: importing(`${ui}/html`),
      [`${cli}/plain.js`]: importing(`${ui}/html`),
      [`${cli}/plain.mjs`]: importing(`${ui}/html`),
      [`${cli}/plain.cjs`]: `import('${ui}/html');\n`,
      [`${cli}/helpers/deep/twice.ts`]: importing('../../../../ui/src/html') + importing('../../../../core/src/TSContext'),
      // Redirects that are not the source file of the name, that wrap it, or that sit beside a plain import of it.
      [`${cli}/redirect-other.ts`]: mock('@djodjonx/neosyringe-ui', `${ui}/html`),
      [`${cli}/redirect-unknown.ts`]: mock('unknown-package', `${ui}/index`),
      [`${cli}/redirect-wrapped.ts`]:
        `vi.mock('@djodjonx/neosyringe-ui', async () => ({ ...(await import('${ui}/index')), a: 1 }));\n`,
      [`${cli}/redirect-and-import.ts`]: mock('@djodjonx/neosyringe-ui', `${ui}/index`) + importing(`${ui}/index`),
    };
    const uncounted: Record<string, string> = {
      [`${lsp}/by-name.ts`]: importing('@djodjonx/neosyringe-ui'),
      [`${lsp}/own.ts`]: importing('../src/server'),
      [`${lsp}/other-tests.ts`]: importing('../../ui/tests/helper') + importing('../../ui/dist/index.js'),
      [`${lsp}/text.ts`]: `readFileSync(new URL('${ui}/html.ts', import.meta.url));\nreadFileSync('${ui}/html.ts');\n`,
      [`${lsp}/redirect-folder.ts`]: mock('@djodjonx/neosyringe-ui', ui),
      [`${lsp}/redirect-file.ts`]: mock('@djodjonx/neosyringe-ui', `${ui}/index`, 'doMock'),
      [`${lsp}/redirect-entry.ts`]: mock('@djodjonx/neosyringe-core/generator', '../../core/src/generator/index'),
      [`${lsp}/types.d.ts`]: importing(`${ui}/html`),
      [`${lsp}/types.d.mts`]: importing(`${ui}/html`),
      [`${lsp}/data.json`]: '{}\n',
      [`${lsp}/fixtures/a.ts`]: importing('../../../ui/src/html'),
      [`${lsp}/node_modules/a.ts`]: importing('../../../ui/src/html'),
      [`${lsp}/dist/a.js`]: importing('../../../ui/src/html'),
      'tests/fixtures/a.ts': importing('../../packages/ui/src/html'),
      'tests/loose.ts': importing('../packages/ui/src/html'),
    };
    const root = makeRoot({
      'tsconfig.json': JSON.stringify({ compilerOptions: { paths: { '@djodjonx/neosyringe-ui': ['./packages/ui/src'] } } }),
      'packages/ui/src/index.ts': 'export const index = 1;\n',
      'packages/ui/src/html.ts': 'export const html = 1;\n',
      'packages/core/src/TSContext.ts': 'export const TSContext = 1;\n',
      'packages/core/src/generator/index.ts': 'export const generator = 1;\n',
      // For a folder of `tests/`, every package is another one.
      'tests/e2e/a.ts': importing('../../packages/core/src/TSContext'),
      ...counted,
      ...uncounted,
    });

    expect(testImportsOf(measure(root))).toEqual([
      { folder: cli, files: Object.keys(counted).length },
      { folder: 'tests/e2e', files: 1 },
    ]);
  });

  it('check fails on a test import count that differs in either direction', () => {
    const source = importing('../../packages/ui/src/html');
    const one = { 'tests/ci/a.ts': source };
    const two = { ...one, 'tests/ci/b.ts': source };
    const reportOf = (files: Record<string, string>) => measure(makeRoot(files));
    const stored = reportOf(one);

    expect(check(reportOf(one), stored)).toEqual([]);
    expect(check(reportOf(two), stored)).toEqual(['testImports tests/ci: stored 1, measured 2']);
    expect(check(stored, reportOf(two))).toEqual(['testImports tests/ci: stored 2, measured 1']);
    expect(check(reportOf({ ...one, 'tests/e2e/a.ts': source }), stored)).toEqual(['testImports tests/e2e: stored 0, measured 1']);
    // The last counted file of a folder stops counting: the folder left.
    expect(check(reportOf({ 'tests/ci/a.ts': 'export const a = 1;\n' }), stored)).toEqual(['testImports tests/ci: stored 1, measured 0']);
    expect(check(reportOf({ ...one, 'tests/e2e/a.ts': 'export const a = 1;\n' }), stored)).toEqual([]);
  });

  it('the stored test imports are the measured ones of the repo', { timeout: SLOW }, () => {
    const measured = testImportsOf(repoReport);
    // A measure that finds nothing would equal an empty store: this file alone imports core by path.
    expect(measured).toEqual(expect.arrayContaining([expect.objectContaining({ folder: 'tests/ci' })]));
    expect(testImportsOf(readBaseline())).toEqual(measured);
  });

  // The three texts are the only holders of how the count is read.
  it('the record, the types and the library head say how test imports are measured', () => {
    const library = readRepo('scripts/ci/lib/architecture.mjs');
    const record = readRepo(RECORD);
    const texts = {
      record: sectionOf(record, 'How it is measured'),
      head: library.slice(0, library.indexOf('\nimport ')).replaceAll('\n//', ' ').replaceAll(/\s+/g, ' '),
      types: readRepo('scripts/ci/lib/architecture.d.mts').replaceAll(/\n\s*(\*|\/\/) ?/g, ' ').replaceAll(/\s+/g, ' '),
    };
    for (const [name, text] of Object.entries(texts)) {
      for (const said of ['testImports', 'packages/<name>/tests', 'tests/<name>', 'packages/<other>/src', 'fixtures', 'vi.mock', 'counts once']) {
        expect(text, name).toContain(said);
      }
    }
    expect(record).not.toContain('- Test files (`*.test.ts`), declaration files and files outside `packages/*/src` are not scanned.');
  });
});
