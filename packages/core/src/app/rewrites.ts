import type { DependencyGraph, DependencyNode, SourceOrigin, SourceRewrite } from '../analyzer/types';
import type { ProgramView, SourceFileRef } from '../compiler';
import { snapshotOfFiles, type Snapshot } from '../generator';
import type { SourceEdit, UsedTokenEntry } from '../model/sourceEdit';
import { collectUseSiteEdits } from './useSiteEdits';

function visitServices(graph: DependencyGraph, visit: (node: DependencyNode) => void): void {
  for (const node of graph.nodes.values()) visit(node);
  if (!graph.multiNodes) return;
  for (const nodes of graph.multiNodes.values()) {
    for (const node of nodes) visit(node);
  }
}

/**
 * The edits that sit entirely inside `origin`, as rewrites of that range. A use-site call inside a
 * provider or a useValue is one of them: the generator writes its text, and copies the rest.
 */
export function rewritesIn(origin: SourceOrigin, edits: readonly SourceEdit[]): SourceRewrite[] {
  const end = origin.start + origin.length;
  return edits
    .filter((edit) => edit.start >= origin.start && edit.end <= end)
    .map(({ start, end: stop, text }) => ({ start, end: stop, text }))
    .sort((left, right) => left.start - right.start || left.end - right.end);
}

/** What the rewrites of one file are read from: the view, the file, and the use-site edits found in it. */
export interface RewriteReads {
  view: ProgramView;
  file: SourceFileRef | undefined;
  edits: readonly SourceEdit[];
  root: string;
  typed?: boolean;
  usedTokens: Map<string, UsedTokenEntry>;
  /** Use-site edits of the other files, walked once per call. */
  foreign: Map<SourceFileRef, readonly SourceEdit[]>;
}

/** Use-site edits of one foreign file, walked once per call. */
function foreignUseEdits(reads: RewriteReads, file: SourceFileRef): readonly SourceEdit[] {
  const cached = reads.foreign.get(file);
  if (cached) return cached;
  const collected = collectUseSiteEdits(reads.view, file, reads.root, reads.usedTokens, { typed: reads.typed });
  reads.foreign.set(file, collected);
  return collected;
}

/**
 * Carries the use-site rewrites of a provider or a useValue on the graph, as data next to its origin.
 * `factorySource` and `valueSource` keep the original text: the copy is still a copy.
 * A registration that lives in another file is rewritten from the edits of that file.
 */
export function attachRewrites(graph: DependencyGraph, reads: RewriteReads): void {
  const { view } = reads;
  visitServices(graph, (node) => {
    const { service } = node;
    const origin = service.type === 'factory' ? service.factoryOrigin : service.type === 'value' ? service.valueOrigin : undefined;
    if (!origin || !service.registrationOrigin) return;
    // The file of the registration is read from the view that analysed it: the graph holds its name, not the file.
    const registrationFile = view.sourceFile(service.registrationOrigin.file);
    if (!registrationFile || view.syntax.fileNameOf(registrationFile) !== origin.file) return;
    const fileEdits = registrationFile === reads.file ? reads.edits : foreignUseEdits(reads, registrationFile);
    const rewrites = rewritesIn(origin, fileEdits);
    if (rewrites.length === 0) return;
    if (service.type === 'factory') service.factoryRewrites = rewrites;
    else service.valueRewrites = rewrites;
  });
}

/**
 * The texts the generators copy from, read from the view, once for every container of a
 * file. Only the files the graphs name as an origin are held: the id is a hash of what is held, and a
 * Program holds thousands of files nobody copies from. A file the view does not hold is left out:
 * a generator copies nothing from a file the snapshot lacks, it never reads the text from elsewhere.
 */
export function analysisSnapshot(graphs: readonly DependencyGraph[], view: ProgramView): Snapshot {
  const files = new Map<string, string>();
  const read = (name: string): void => {
    if (files.has(name)) return;
    const file = view.sourceFile(name);
    if (file !== undefined) files.set(name, view.syntax.fullTextOf(file));
  };
  for (const graph of graphs) {
    visitServices(graph, (node) => {
      for (const origin of [node.service.factoryOrigin, node.service.valueOrigin]) {
        if (origin) read(origin.file);
      }
    });
  }
  return snapshotOfFiles(files);
}
