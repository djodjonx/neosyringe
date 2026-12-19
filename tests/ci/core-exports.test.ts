import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import * as ts from 'typescript';
import { compareExports, exportsOf } from '../../scripts/ci/lib/core-exports.mjs';
import { recordOf, stringsOf } from './helpers/json';

// #313: each entry of core exports a written list of names, and a required test compares the two.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** entry name -> its source file. The four production entries come first, then the one only tests read. */
const ENTRIES: Readonly<Record<string, string>> = {
  analyzer: 'packages/core/src/analyzer/index.ts',
  generator: 'packages/core/src/generator/index.ts',
  context: 'packages/core/src/TSContext.ts',
  app: 'packages/core/src/app/index.ts',
  testing: 'packages/core/src/app/testing.ts',
};
const PRODUCTION = ['analyzer', 'generator', 'context', 'app'];
/** The four lists of the base of #328, before `app` existed. */
const BASE_ENTRIES = ['analyzer', 'generator', 'context', 'testing'];
const TEST_ONLY = ['ConfigCollector', 'HashUtils', 'NormalizedDiagnostic', 'analysisCounters', 'memberKindOf', 'normalizeDiagnostic'];

const stored = recordOf(readFileSync(path.join(root, 'scripts/ci/lib/core-exports.json'), 'utf8'), 'core-exports.json');
const storedList = (entry: string): string[] => stringsOf(stored[entry]);
const entryFile = (entry: string): string => path.join(root, ENTRIES[entry] ?? '');

const scratch: string[] = [];
afterEach(() => {
  for (const directory of scratch.splice(0)) rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

/** A temp entry file holding `source`; the directory is removed after the test. */
function tempEntry(source: string): string {
  const directory = mkdtempSync(path.join(tmpdir(), 'core-exports-'));
  scratch.push(directory);
  mkdirSync(directory, { recursive: true });
  const file = path.join(directory, 'index.ts');
  writeFileSync(file, source);
  return file;
}

// The export lists are read from a TypeScript program of each entry: a run on a busy runner needs more than the 5000 ms default.
describe('core entry export lists', { timeout: 120_000 }, () => {
  it('the five entries match the stored lists', () => {
    const messages: string[] = [];
    for (const entry of Object.keys(ENTRIES)) {
      expect(existsSync(entryFile(entry)), `${ENTRIES[entry]} exists`).toBe(true);
      messages.push(...compareExports(entry, exportsOf(entryFile(entry)), storedList(entry)));
    }
    expect(messages).toEqual([]);
  });

  it('four base lists unchanged', () => {
    const base = recordOf(readFileSync(path.join(root, 'tests/ci/fixtures/ftp/base-core-exports.json'), 'utf8'), 'base-core-exports.json');
    // The stored file holds the four lists of the base, name for name, and the new `app` list beside them.
    expect(Object.keys(stored).sort()).toEqual([...BASE_ENTRIES, 'app'].sort());
    for (const entry of BASE_ENTRIES) {
      expect(storedList(entry), `${entry} stored list`).toEqual(stringsOf(base[entry]));
      expect(exportsOf(entryFile(entry)), `${entry} exports`).toEqual(stringsOf(base[entry]));
    }
    expect(storedList('app')).toEqual(expect.arrayContaining(['planFileTransform', 'SourceEdit', 'NEO_MARKER_NAMES']));
  });

  it('the generator entry exports GeneratorOptions', () => {
    // The options object of `new Generator(graph, options)` is a public type: the entry and its written list name it together.
    expect(exportsOf(entryFile('generator'))).toContain('GeneratorOptions');
    expect(storedList('generator')).toContain('GeneratorOptions');
  });

  it('the six test names are only in the testing entry', () => {
    expect(existsSync(entryFile('testing')), `${ENTRIES.testing} exists`).toBe(true);
    expect(exportsOf(entryFile('testing'))).toEqual(TEST_ONLY);
    expect(storedList('testing')).toEqual(TEST_ONLY);
    for (const entry of PRODUCTION) {
      const names = exportsOf(entryFile(entry));
      expect(names.filter((name) => TEST_ONLY.includes(name)), `${entry} exports no test-only name`).toEqual([]);
      expect(storedList(entry).filter((name) => TEST_ONLY.includes(name)), `${entry} list holds no test-only name`).toEqual([]);
    }
  });

  it('a new value or type export fails and names the entry and the name', () => {
    const base = tempEntry('export const kept = 1;\n');
    const storedNames = exportsOf(base);
    expect(storedNames).toEqual(['kept']);

    const withValue = tempEntry('export const kept = 1;\nexport const addedValue = 2;\n');
    const valueMessages = compareExports('analyzer', exportsOf(withValue), storedNames);
    expect(valueMessages).toHaveLength(1);
    expect(valueMessages[0]).toContain('analyzer');
    expect(valueMessages[0]).toContain('addedValue');

    const withType = tempEntry('export const kept = 1;\nexport type AddedType = { readonly a: 1 };\n');
    const typeMessages = compareExports('generator', exportsOf(withType), storedNames);
    expect(typeMessages).toHaveLength(1);
    expect(typeMessages[0]).toContain('generator');
    expect(typeMessages[0]).toContain('AddedType');
    expect(typeMessages[0]).not.toContain('kept');
  });

  it('a stale name fails and is named, also for an empty entry', () => {
    const one = tempEntry('export const kept = 1;\n');
    const stale = compareExports('context', exportsOf(one), ['kept', 'gone']);
    expect(stale).toHaveLength(1);
    expect(stale[0]).toContain('context');
    expect(stale[0]).toContain('gone');
    expect(stale[0]).not.toContain('kept');

    const empty = tempEntry('export {};\n');
    expect(exportsOf(empty)).toEqual([]);
    const emptyMessages = compareExports('testing', exportsOf(empty), ['gone']);
    expect(emptyMessages).toHaveLength(1);
    expect(emptyMessages[0]).toContain('testing');
    expect(emptyMessages[0]).toContain('gone');
  });

  it('the three entry files hold no export star', () => {
    const found: string[] = [];
    for (const entry of PRODUCTION) {
      const text = readFileSync(entryFile(entry), 'utf8');
      const source = ts.createSourceFile(ENTRIES[entry] ?? entry, text, ts.ScriptTarget.ESNext, true);
      for (const statement of source.statements) {
        const star = ts.isExportDeclaration(statement) && (statement.exportClause === undefined || ts.isNamespaceExport(statement.exportClause));
        if (star) found.push(`${ENTRIES[entry]}: ${statement.getText(source)}`);
      }
    }
    expect(found).toEqual([]);
  });

  it('every consumer-dist probe of a core entry is a listed export', () => {
    // NAMED is not exported and the script runs its whole flow at top level: read it as text.
    const text = readFileSync(path.join(root, 'scripts/ci/consumer-dist.mjs'), 'utf8');
    const block = /const NAMED = \[([\s\S]*?)\n\];/.exec(text);
    expect(block, 'consumer-dist.mjs declares NAMED').not.toBeNull();
    const probes = [...(block?.[1] ?? '').matchAll(/\[\s*'(@djodjonx\/neosyringe-core\/[a-z]+)'\s*,\s*'([^']+)'\s*\]/g)].map((match) => ({
      entry: (match[1] ?? '').replace('@djodjonx/neosyringe-core/', ''),
      name: match[2] ?? '',
    }));
    expect(probes, 'the core probes of NAMED').toHaveLength(5);
    const unlisted = probes.filter((probe) => !storedList(probe.entry).includes(probe.name)).map((probe) => `${probe.entry}: ${probe.name}`);
    expect(unlisted).toEqual([]);
  });
});
