import { describe, expect, it } from 'vitest';
import { diagnosticCodes, goldenCases, RUNTIME_CODES } from '../../../../tests/e2e/helpers/golden-corpus';
import { firstDifference, runCorpus, sourceDirectories, type CaseResult } from './golden';

/** The golden corpus runs 73 cases through two compilers: the default 5 s of a test does not hold it. */
const CORPUS_TIMEOUT = 600_000;

let corpus: Promise<CaseResult[]> | undefined;
/** The corpus is analysed once for the three tests below; every process and temp directory is released inside. */
function corpusResults(): Promise<CaseResult[]> {
  corpus ??= runCorpus();
  return corpus;
}

describe('golden corpus on the native binding', () => {
  it('native graph model equals classic for every source', async () => {
    const results = await corpusResults();
    expect(results.length).toBeGreaterThan(0);
    for (const result of results) {
      // Both bindings analyse the same root files.
      expect(result.native.roots, `${result.name}: root files`).toEqual(result.classic.roots);
      expect(result.classic.roots, `${result.name}: root files are the entry alone`).toHaveLength(1);
      // A refusal (`extractAll` throws) is a value of `graphs`: same class, same message.
      const difference = firstDifference(result.classic.graphs, result.native.graphs);
      expect(difference, `${result.name}: first differing path of the graphs`).toBeUndefined();
    }
  }, CORPUS_TIMEOUT);

  it('native token ids and diagnostics equal classic for every source', async () => {
    for (const result of await corpusResults()) {
      expect(result.native.tokens, `${result.name}: token ids`).toEqual(result.classic.tokens);
      expect(result.native.rows, `${result.name}: diagnostics`).toEqual(result.classic.rows);
    }
  }, CORPUS_TIMEOUT);

  it('the corpus is whole and every diagnostic code is seen', async () => {
    const results = await corpusResults();
    const directories = sourceDirectories();
    expect(directories.length).toBeGreaterThan(0);
    expect(results.map((result) => result.name).sort()).toEqual(directories);
    expect(goldenCases()).toHaveLength(directories.length);
    const seen = new Set(results.flatMap((result) => (Array.isArray(result.native.rows) ? result.native.rows : []).map((row) => String(Reflect.get(row as object, 'code')))));
    const expected = diagnosticCodes().filter((code) => !(RUNTIME_CODES as readonly string[]).includes(code)).sort();
    expect([...seen].sort()).toEqual(expected);
    // The cases with no registration at all, named: a refusal (`diag-NEO_CONFIG_UNSUPPORTED`), an empty file, and the cases whose
    // tokens are all refused. Measured on the classic binding; the native one gives the same.
    const empty = results.filter((result) => result.native.tokens.every((tokens) => tokens.length === 0)).map((result) => result.name);
    expect(empty.sort()).toEqual([
      'diag-NEO_ASYNC_TRANSIENT',
      'diag-NEO_CONFIG_UNSUPPORTED',
      'diag-NEO_FACTORY_DEPENDENCIES_REQUIRED',
      'diag-NEO_MULTI_REQUIRES_RESOLVE_ALL',
      'diag-NEO_TOKEN_BOUNDARY_UNSUPPORTED',
      'edge-end-of-file',
      'new-api-errors-factory-dependencies',
      'new-api-multi',
    ]);
  }, CORPUS_TIMEOUT);
});
