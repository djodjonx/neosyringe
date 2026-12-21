import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll } from 'vitest';
import { diskFiles } from '../../../packages/core/src/app/diskFiles';
import type { CompilerBinding, ProgramView, SourceFiles } from '../../../packages/core/src/compiler';
import { selectBinding } from '../../../packages/core/src/bindings/typescript-classic/select';

/**
 * The way a test of tests/e2e gives the Analyzer a program: through the binding that core selects from the installed compiler
 * (classic on 5.9 and 6.0, native on 7.1), never through a `ts.Program` that the test built with its own `typescript`.
 *
 * `files` are the virtual files, by absolute path; every other file is read from the disk, as a program does. The views opened
 * here are closed after the file's last test (the native binding holds a compiler process).
 */

let selected: CompilerBinding | undefined;
const opened: ProgramView[] = [];

/** The binding of this run. Throws with the reason when the installed TypeScript is not supported. */
export function bindingOfRun(): CompilerBinding {
  if (selected === undefined) {
    const picked = selectBinding();
    if ('unsupported' in picked) throw new Error(picked.unsupported);
    selected = picked.binding;
  }
  return selected;
}

afterAll(() => {
  for (const view of opened.splice(0)) view.close();
  selected?.close?.();
  selected = undefined;
});

export interface VirtualProject {
  /** Absolute path -> text. These win over the disk. */
  files: Readonly<Record<string, string>>;
  /** The root files of the program; every virtual file when absent. */
  roots?: readonly string[];
  /** The compiler options of the binding (its own object, from `resolveProject`); `{}`, the compiler's own defaults, when absent. */
  options?: unknown;
}

/** The spelling both compilers share for one file: absolute, with `/`. */
function spelled(fileName: string): string {
  return path.resolve(fileName).split(path.sep).join('/');
}

/** A source-file port that serves `files` first and the disk for the rest. */
export function filesOver(files: Readonly<Record<string, string>>): SourceFiles {
  const served = new Map(Object.entries(files).map(([fileName, text]) => [spelled(fileName), text]));
  return {
    read: (fileName) => served.get(spelled(fileName)) ?? diskFiles.read(fileName),
    exists: (fileName) => served.has(spelled(fileName)) || diskFiles.exists(fileName),
  };
}

/** One program over `project`, as a view the Analyzer reads. `binding` is the one of the run unless a test reads with another copy of core (its dist). */
export function openProgramView(project: VirtualProject, binding: CompilerBinding = bindingOfRun()): ProgramView {
  const view = binding.openView(
    { options: project.options ?? {}, fileNames: [...(project.roots ?? Object.keys(project.files))] },
    filesOver(project.files),
  );
  opened.push(view);
  return view;
}

/** Closes a view now, before the end of the file: a corpus of hundreds of cases must not keep hundreds of programs open. */
export function closeView(view: ProgramView): void {
  const at = opened.indexOf(view);
  if (at >= 0) opened.splice(at, 1);
  view.close();
}

/** The options and the root files of a tsconfig on the disk, read by the binding. */
export function projectOf(tsconfig: string, binding: CompilerBinding = bindingOfRun()): { options: unknown; fileNames: string[] } {
  const project = binding.resolveProject({ cwd: path.dirname(tsconfig), project: tsconfig });
  return { options: project.options, fileNames: project.fileNames };
}

/** One program of one virtual file, named relative to the working directory as the analysis root is (`process.cwd()`). */
export function openSingleFile(fileName: string, text: string, options?: unknown): ProgramView {
  return openProgramView({ files: { [path.resolve(fileName)]: text }, options });
}

/**
 * The options of the binding for the `compilerOptions` of a tsconfig, as text (`target: 'ES2022'`): the binding reads them with its
 * own parser, so the same call gives the object that the classic and the native compiler each take. Enum numbers would not do.
 */
export function optionsFrom(compilerOptions: Readonly<Record<string, unknown>>, binding: CompilerBinding = bindingOfRun()): unknown {
  const directory = mkdtempSync(path.join(tmpdir(), 'program-view-'));
  try {
    writeFileSync(path.join(directory, 'root.ts'), '');
    writeFileSync(path.join(directory, 'tsconfig.json'), JSON.stringify({ compilerOptions, files: ['root.ts'] }));
    const project = binding.resolveProject({ cwd: directory, project: 'tsconfig.json' });
    if (project.parseErrors.length > 0) throw new Error(`The compiler options are refused: ${project.parseErrors.map((error) => error.text).join('; ')}`);
    return project.options;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
