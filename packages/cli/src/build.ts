/**
 * `neosyringe-check build`: compiles a project that builds with `tsc` alone, on TypeScript 7.1.
 *
 * TypeScript 7 has no custom transformer, so the containers are generated before the compiler reads the files. The command opens a
 * session of the 7.1 compiler on the project, validates the containers (the check, with its report), plans every file, and gives
 * the compiler the transformed text of each file as an overlay: the files on the disk are never changed. The compiler emits from the
 * overlays and the emitted source maps are composed with the edits, so a stack trace names the original line.
 *
 * A container error writes no file. A type error follows `noEmitOnError`, as `tsc` does. `.d.ts` files stay as emitted.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { AnalysisError } from '@djodjonx/neosyringe-core/analyzer';
import { checkScopeTypes, planFileTransform, type ScopeTypeError, type ScopeTypes, type TransformState } from '@djodjonx/neosyringe-core/app';
import type { CompilerSession, ProgramView, ResolvedProject } from '@djodjonx/neosyringe-core/context';
import type { MapSource, SessionFileMap } from '@djodjonx/neosyringe-plugin';
import { renderTextReport } from './diagnostics';

/** An error the compiler reports while it emits: the shape `EmitDiagnostic` has in core. Positions are zero-based, in the text the session holds. */
interface EmitDiagnostic {
  readonly fileName?: string;
  readonly line?: number;
  readonly character?: number;
  readonly code: number;
  readonly text: string;
}

/**
 * The session of the 7.1 binding: it emits what its overlays say, to a sink. The shape `EmittingSession` has in core, which the public
 * entry of core does not export: the session is read for `emit` and used through this shape only.
 */
export interface EmittingSession extends CompilerSession {
  emit(sink: { writeFile(fileName: string, text: string, sourceFiles?: readonly { fileName: string }[]): void }): {
    emitSkipped: boolean;
    diagnostics: readonly EmitDiagnostic[];
  };
}

/** What the build reports with: where the progress lines go, and the directory the paths are shown from. */
export interface BuildContext {
  readonly cwd: string;
  readonly info: (message: string) => void;
}

/** The refusal of a TypeScript the command cannot run on: 5.9 and 6.0 keep ts-patch. */
export function buildNeedsSevenMessage(version: string): string {
  return `NEO_TYPESCRIPT_UNSUPPORTED: neosyringe-check build runs on typescript 7.1 only; found typescript ${version}. `
    + 'On typescript 5.9 and 6.0, build with ts-patch: set up the transformer and run "neosyringe-tsc-guard && tsc" (https://djodjonx.github.io/neosyringe/guide/setup/tsc).';
}

export function isEmittingSession(session: CompilerSession): session is EmittingSession {
  return typeof (session as Partial<EmittingSession>).emit === 'function';
}

function slashed(file: string): string {
  return file.replace(/\\/g, '/');
}

/**
 * The plugin is read when a build starts: `neosyringe-check` and `doctor` never load it, and a TypeScript the plugin does not support
 * still gets the message of the check.
 */
function loadPlugin(): Promise<typeof import('@djodjonx/neosyringe-plugin')> {
  return import('@djodjonx/neosyringe-plugin');
}

/** What the plan of the files holds: the text each edited file is given, its map, and the errors found. */
interface Planned {
  readonly overlays: Map<string, string>;
  readonly maps: Map<string, SessionFileMap>;
  readonly errors: AnalysisError[];
}

/**
 * Plans every file of the project on one view. A file with no marker is left as it is. The errors of the containers are collected,
 * not thrown: the report lists them all. A marker the build cannot read throws, with the text the build prints. A file with an
 * accepted `@ts-expect-error` of a scope call is given its `ignored` text, whether the plan edits it or not: every offset of it is
 * the one of the source.
 */
function planProject(view: ProgramView, project: ResolvedProject, plugin: Awaited<ReturnType<typeof loadPlugin>>, ignored: ScopeTypes['ignored']): Planned {
  const { applyMappedEdits, siblingSourceName } = plugin;
  const state: TransformState = { registeredTokens: new Set(), usedTokens: new Map(), generatedContainerVars: new Set() };
  const planned: Planned = { overlays: new Map(), maps: new Map(), errors: [] };
  for (const name of project.fileNames) {
    const file = slashed(name);
    const source = view.sourceFile(file);
    if (source === undefined || /\.d\.[cm]?ts$/.test(file)) continue;
    const text = view.syntax.fullTextOf(source);
    const plan = planFileTransform({
      view,
      file,
      context: { root: project.root, validation: 'strict' },
      // `typed`: the compiler type-checks the generated text, as it does the Program of the ts-patch transformer. Its options say how
      // an import names a file.
      options: { debugHelpers: false, testOverrides: false, typed: true, compilerOptions: project.options, tsconfig: project.configPath, dependenciesOf: () => [], state, text },
    });
    if (plan.kind === 'skip') continue;
    if (plan.diagnostics.length > 0) {
      planned.errors.push(...plan.diagnostics);
      continue;
    }
    if (plan.edits.length === 0) continue;
    const extras: MapSource[] = plan.copies.map((copy) => ({ name: siblingSourceName(file, plan.file, copy.file), text: copy.text }));
    const edited = applyMappedEdits(ignored.get(file) ?? text, plan.marked ?? plan.edits, file, extras);
    planned.overlays.set(file, edited.code);
    planned.maps.set(file, { map: edited.map, originalText: text, code: edited.code, layout: edited.layout, copied: plan.copies });
  }
  for (const [file, text] of ignored) {
    if (!planned.overlays.has(file)) planned.overlays.set(file, text);
  }
  return planned;
}

/** `file:line:column: error TS2322: text`, at the source: the compiler read the edited text of the files the build edited. */
function describeDiagnostic(diagnostic: EmitDiagnostic, planned: Planned, plugin: Awaited<ReturnType<typeof loadPlugin>>, cwd: string): string {
  const { fileName, line, character, code, text } = diagnostic;
  if (fileName === undefined) return `error TS${code}: ${text}`;
  if (line === undefined || character === undefined) return `${slashed(path.relative(cwd, fileName))}: error TS${code}: ${text}`;
  const record = planned.maps.get(fileName);
  const at: ReturnType<typeof plugin.sourceLocationOf> = record ? plugin.sourceLocationOf(record, line, character) : { line, character };
  const where = `${slashed(path.relative(cwd, at.file ?? fileName))}:${at.line + 1}:${at.character + 1}`;
  return `${where}: error TS${code}: ${text}${at.note ? ` ${at.note}` : ''}`;
}

/** `file:line:column: error TS2322: text` of an error read on the source program, with the chain of its message under it. */
function describeScopeError({ file, line, character, code, text, chain }: ScopeTypeError, cwd: string): string {
  return [`${slashed(path.relative(cwd, file))}:${line + 1}:${character + 1}: error TS${code}: ${text}`, ...chain].join('\n');
}

/** Prints what stops the build before the compiler is given a file: the report of the containers, then the scope calls. */
function reportRefusal(planned: Planned, scopes: ScopeTypes, cwd: string): void {
  if (planned.errors.length > 0) {
    console.error(`\n❌ Validation failed — ${planned.errors.length} error(s) found:\n`);
    console.error(renderTextReport(planned.errors, cwd, undefined));
    console.error('');
  }
  if (scopes.errors.length > 0) {
    console.error('');
    for (const error of scopes.errors) console.error(describeScopeError(error, cwd));
    console.error(`\n❌ Build failed — ${scopes.errors.length} error(s) found, no file written.`);
  }
}

/**
 * Builds the project. 0 when it compiled with no error, 1 on a container error or a type error inside a scope call (nothing written)
 * and on any other type error (`noEmitOnError` decides whether the files were written). The caller closes the session and the view.
 */
export async function buildProject(session: EmittingSession, view: ProgramView, project: ResolvedProject, { cwd, info }: BuildContext): Promise<number> {
  const plugin = await loadPlugin();
  let planned: Planned;
  let scopes: ScopeTypes;
  try {
    // Read on the source program: before the session is given a file.
    scopes = checkScopeTypes(view);
    planned = planProject(view, project, plugin, scopes.ignored);
  } catch (error: unknown) {
    console.error(`\n❌ ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
  if (planned.errors.length > 0 || scopes.errors.length > 0) {
    reportRefusal(planned, scopes, cwd);
    return 1;
  }
  for (const [file, text] of planned.overlays) session.update(file, text);

  const written: string[] = [];
  const outcome = session.emit({
    writeFile: (fileName, text, sourceFiles) => {
      mkdirSync(path.dirname(fileName), { recursive: true });
      writeFileSync(fileName, plugin.rewriteEmittedOutput(fileName, text, sourceFiles, planned.maps));
      written.push(fileName);
    },
  });
  // With `noEmitOnError`, the compiler gives each error of the program a second time, with the refused emit. An error of a factory
  // copied into a container is also the one of the file it is written in: both are the same line.
  const diagnostics = [...new Set(outcome.diagnostics.map((diagnostic) => describeDiagnostic(diagnostic, planned, plugin, cwd)))];
  if (diagnostics.length > 0) {
    console.error('');
    for (const diagnostic of diagnostics) console.error(diagnostic);
    console.error(`\n❌ Build failed — ${diagnostics.length} error(s) found${written.length > 0 ? ` (${written.length} file(s) written)` : ', no file written'}.`);
    return 1;
  }
  info(`✅ Built ${written.length} file(s).`);
  return 0;
}
