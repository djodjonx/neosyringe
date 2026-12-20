import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import * as ts from 'typescript';
import { Analyzer } from '../../src/analyzer';
import type { AnalysisContext } from '../../src/model/analysisContext';
import { normalizeDiagnostic } from '../../src/analyzer/errors/stableDiagnostic';
import type { createNativeBinding as NativeFactory, NativeProgram } from '../../src/bindings/typescript-native';
import {
  entryOf,
  goldenCases,
  GOLDEN_ROOT,
  portable,
  SOURCES_DIR,
  storedPath,
  TSCONFIG,
  type GoldenCase,
} from '../../../../tests/e2e/helpers/golden-corpus';

/** Every directory of the corpus sources: the corpus is whole when each one is a case. */
export function sourceDirectories(): string[] {
  return readdirSync(SOURCES_DIR, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
}

/** The one case analysed in `compatible` mode: `NEO_CLOSED_REQUIRES_STRICT` fires nowhere else. */
function contextOf(golden: GoldenCase): AnalysisContext {
  return { root: GOLDEN_ROOT, validation: golden.name === 'diag-NEO_CLOSED_REQUIRES_STRICT' ? 'compatible' : 'strict' };
}

/** A call that threw: its error class and message, as plain data, so the two bindings' throws compare too. */
export interface Refused {
  readonly refused: { readonly name: string; readonly message: string };
}

/** What one binding gave for one case: the graphs, or the refusal `extractAll` threw; the rows, or the refusal `extractAllErrors` threw. */
export interface Outcome {
  readonly roots: readonly string[];
  readonly graphs: unknown;
  readonly tokens: readonly (readonly string[])[];
  readonly rows: unknown;
}

export interface CaseResult {
  readonly name: string;
  readonly classic: Outcome;
  readonly native: Outcome;
}

function attempt<T>(read: () => T): T | Refused {
  try {
    return read();
  } catch (error) {
    const failure = error instanceof Error ? error : new Error(String(error));
    return { refused: { name: failure.constructor.name, message: portable(failure.message) } };
  }
}

/** The rows of `diagnostics.json`, from the errors the analyzer lists. */
function rowsOf(analyzer: Analyzer): unknown[] {
  return analyzer.extractAllErrors().map((error) => {
    const normalized = normalizeDiagnostic(error);
    return {
      code: normalized.code,
      severity: normalized.severity,
      message: portable(error.message),
      file: storedPath(normalized.file),
      start: normalized.start,
      length: error.origin.length,
    };
  });
}

function outcomeOf(program: ConstructorParameters<typeof Analyzer>[0], golden: GoldenCase, roots: readonly string[]): Outcome {
  const analyzer = new Analyzer(program, contextOf(golden));
  const graphs = attempt(() => analyzer.extractAll().map((graph) => ({ ...graph, nodes: [...graph.nodes] })));
  return {
    roots,
    graphs,
    tokens: Array.isArray(graphs) ? graphs.map((graph) => graph.nodes.map(([token]) => String(token)).sort()) : [],
    rows: attempt(() => rowsOf(analyzer)),
  };
}

/** The members of an object, a Map or a Set by the name a path gives them: `String(key)` for a Map, `String(value)` for a Set. */
function membersOf(value: object): Map<string, unknown> {
  if (value instanceof Map) return new Map([...value].map(([key, member]) => [String(key), member]));
  if (value instanceof Set) return new Map([...value].map((member) => [String(member), true]));
  return new Map(Object.keys(value).map((key) => [key, Reflect.get(value, key)]));
}

/** `Map`, `Set`, array or plain object: two values of different kinds differ. */
function kindOf(value: object): string {
  return value instanceof Map ? 'map' : value instanceof Set ? 'set' : Array.isArray(value) ? 'array' : 'object';
}

/** The path of the first difference between two values, or `undefined` when they are equal. A Map and a Set are compared by their members. */
export function firstDifference(left: unknown, right: unknown, at = '$', path: readonly object[] = []): string | undefined {
  if (Object.is(left, right)) return undefined;
  if (typeof left !== 'object' || typeof right !== 'object' || left === null || right === null) return at;
  if (kindOf(left) !== kindOf(right)) return at;
  // A value that holds itself is read once on a path: the walk ends instead of looping.
  if (path.includes(left)) return undefined;
  const leftMembers = membersOf(left);
  const rightMembers = membersOf(right);
  const names = [...new Set([...leftMembers.keys(), ...rightMembers.keys()])].sort();
  for (const name of names) {
    const found = firstDifference(leftMembers.get(name), rightMembers.get(name), `${at}.${name}`, [...path, left]);
    if (found !== undefined) return found;
  }
  return undefined;
}

/** The tsconfig of one case, in `dir`: the corpus tsconfig, narrowed to the entry. `rootDir` and `outDir` come from the corpus. */
function writeCaseConfig(dir: string, golden: GoldenCase): string {
  const file = path.join(dir, 'tsconfig.json');
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    file,
    JSON.stringify({ extends: TSCONFIG.split(path.sep).join('/'), include: [], files: [entryOf(golden).split(path.sep).join('/')] }),
  );
  return file.split(path.sep).join('/');
}

/**
 * Analyses every case of the corpus through the classic and the native binding, and returns what each gave. One native process
 * serves the whole corpus, and it is released, with every snapshot and temp directory, even when a case fails.
 */
export async function runCorpus(): Promise<CaseResult[]> {
  const createNative = (await import('../../src/bindings/typescript-native')).createNativeBinding as typeof NativeFactory;
  const sync = await import('typescript-native/sync');
  const ast = await import('typescript-native/ast');
  const is = await import('typescript-native/ast/is');
  const fs = await import('typescript-native/fs');
  const scratch = mkdtempSync(path.join(tmpdir(), 'neosyringe-binding-'));
  const api = new sync.API({ cwd: GOLDEN_ROOT });
  try {
    const results: CaseResult[] = [];
    for (const golden of goldenCases()) {
      const config = writeCaseConfig(path.join(scratch, golden.name), golden);
      const parsed = ts.getParsedCommandLineOfConfigFile(config, {}, {
        ...ts.sys,
        onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
          throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'));
        },
      });
      if (parsed === undefined) throw new Error(`${golden.name}: the case tsconfig did not parse`);
      const classic = outcomeOf(ts.createProgram({ rootNames: parsed.fileNames, options: parsed.options }), golden, parsed.fileNames.map(storedPath));
      const snapshot = api.createSnapshot({ openProjects: [config] });
      try {
        const project = snapshot.getProjects()[0];
        if (project === undefined) throw new Error(`${golden.name}: the native project did not open`);
        const program = project.program as unknown as NativeProgram;
        const roots = project.program.getRootFileNames().map(storedPath);
        const view = createNative({ sync, ast, is, fs }).viewOf(program);
        try {
          results.push({ name: golden.name, classic, native: outcomeOf(view, golden, roots) });
        } finally {
          view.close();
        }
      } finally {
        snapshot.dispose();
      }
    }
    return results;
  } finally {
    api.close();
    rmSync(scratch, { recursive: true, force: true });
  }
}
