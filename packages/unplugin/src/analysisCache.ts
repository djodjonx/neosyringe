import { realpathSync } from 'node:fs';
import * as path from 'node:path';
import { cloneGraph } from '@djodjonx/neosyringe-core/app';
import type { DependencyGraph } from '@djodjonx/neosyringe-core/analyzer';
import { TSContext, type ClassicProgram } from '@djodjonx/neosyringe-core/context';
import { bindingOf } from './compilerBinding';
import { RevisionCache } from './invalidation';

/**
 * The part of the session state the analysis counters and the graph cache read and write. `SessionState` has all of it:
 * this module names what it needs so that it imports nothing from the session.
 */
export interface AnalysisCacheState {
  filesParsed: number;
  graphsBuilt: number;
  analysesBuilt?: number;
  containersAnalysed?: number;
  analysedEntries?: string[];
  snapshotCache?: RevisionCache<DependencyGraph[]>;
  graphs?: DependencyGraph[];
  graphRevision?: string;
}

export function readAnalysisCounters(state: AnalysisCacheState): {
  filesParsed: number;
  graphsBuilt: number;
} {
  return {
    filesParsed: state.filesParsed,
    graphsBuilt: state.graphsBuilt,
  };
}

export function noteFileParsed(state: AnalysisCacheState): void {
  state.filesParsed += 1;
}

export function noteGraphsBuilt(state: AnalysisCacheState, count: number): void {
  state.graphsBuilt += count;
}

export function noteAnalysisBuilt(state: AnalysisCacheState): void {
  state.analysesBuilt = (state.analysesBuilt ?? 0) + 1;
}

/** Containers an analysis collected. A transform pays for the containers its file imports, not for the project. */
export function noteContainersAnalysed(state: AnalysisCacheState, count: number): void {
  state.containersAnalysed = (state.containersAnalysed ?? 0) + count;
}

/** Canonical path. A missing file keeps its parent real path plus its own name. */
export function canonicalPath(file: string): string {
  const abs = path.resolve(file);
  try {
    return realpathSync(abs).replace(/\\/g, '/');
  } catch {
    try {
      const parent = realpathSync(path.dirname(abs)).replace(/\\/g, '/');
      return `${parent}/${path.basename(abs)}`;
    } catch {
      return abs.replace(/\\/g, '/');
    }
  }
}

/** Paths of the last chain read, so a transform does not read the same tsconfig twice. */
let lastChain: { root: string; files: string[] } | undefined;

function chainFiles(reads: { file: string }[]): string[] {
  const files: string[] = [];
  for (const row of reads) {
    const file = row.file.replace(/\\/g, '/');
    if (!files.includes(file)) files.push(file);
  }
  return files;
}

/**
 * Text of the tsconfig plus every file `extends` makes TypeScript read.
 * The root file is separated from the chain so a chain-only edit is visible.
 */
export function configChainTexts(configPath: string): string {
  const reads = bindingOf().configChain(configPath);
  const root = path.resolve(configPath);
  lastChain = { root, files: chainFiles(reads) };
  const rootText = reads.find((row) => row.file === root)?.text ?? '';
  const extended = reads
    .filter((row) => row.file !== root)
    .map((row) => `${row.file}\0${row.text}`)
    .join('\0\0');
  return `${root}\0${rootText}\0${extended}`;
}

/** Absolute paths `configChainTexts` reads: the tsconfig and its `extends` chain. */
export function configChainFiles(configPath: string): string[] {
  const root = path.resolve(configPath);
  if (lastChain?.root === root) return lastChain.files;
  const files = chainFiles(bindingOf().configChain(configPath));
  lastChain = { root, files };
  return files;
}

/** The files of the tsconfig chain with `/`, or none when there is no tsconfig. A session lists what an entry imports, not these. */
export function configChainOf(configPath: string | undefined): string[] {
  return configPath === undefined || configPath === '' ? [] : configChainFiles(configPath).map((file) => file.replace(/\\/g, '/'));
}

/**
 * A content graph cache was slower on the first build than the same work without it, so no graph
 * is kept by text. A host program keeps one clean copy for the other files of that same program (`graphRevision`).
 * A plugin transform (`scope`) reads the view of one entry (`CompilerSession.view({ entry })`): the containers of the files
 * that entry imports are analysed once for that view's revision and kept for it. An entry keeps its analysis while its
 * revision holds, so a change reaches the entries that import the file and no other.
 *
 * The graphs `build` returns belong to the analysis snapshot of their view, which every
 * analyzer on that view shares. A transform writes into the graphs it gets (attachRewrites),
 * so every path returns copies and never the snapshot's own objects.
 */
export function graphsForProgram(
  state: AnalysisCacheState,
  build: () => DependencyGraph[],
  hostProgram: ClassicProgram | undefined,
  scope?: { revision: string; file: string },
): DependencyGraph[] {
  if (scope && !hostProgram) {
    const cache = state.snapshotCache ?? new RevisionCache<DependencyGraph[]>();
    state.snapshotCache = cache;
    const analysed = cache.getOrCompute(scope.file, scope.revision, () => {
      noteAnalysisBuilt(state);
      (state.analysedEntries ??= []).push(scope.file);
      const graphs = build();
      noteContainersAnalysed(state, graphs.length);
      return graphs;
    });
    const own = analysed.filter((graph) => (graph.sourceFileName ?? scope.file).replace(/\\/g, '/') === scope.file);
    noteGraphsBuilt(state, own.length);
    return own.map(cloneGraph);
  }
  noteAnalysisBuilt(state);
  const fresh = build();
  noteContainersAnalysed(state, fresh.length);
  noteGraphsBuilt(state, fresh.length);
  if (!hostProgram) {
    state.graphs = undefined;
    state.graphRevision = undefined;
    return fresh.map(cloneGraph);
  }
  const clean = fresh.map(cloneGraph);
  state.graphs = clean;
  state.graphRevision = TSContext.view(hostProgram).revision;
  return clean.map(cloneGraph);
}

/** Drops the last graphs. */
export function releaseGraphCache(state: AnalysisCacheState): void {
  state.graphs = undefined;
  state.graphRevision = undefined;
  state.snapshotCache?.clear();
}
