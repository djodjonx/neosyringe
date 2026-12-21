// A program of virtual files, read by the compiler binding that the built core selects (classic on 5.9/6.0, native on 7.1).
// The benches and measure scripts hand core this view, never a `ts.Program` of their own: on 7.1 core cannot read one.
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

/** The options of `binding` for the `compilerOptions` of a tsconfig, written as text (`target: 'ES2022'`). */
export function optionsFrom(binding, compilerOptions) {
  const directory = mkdtempSync(path.join(tmpdir(), 'binding-view-'));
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

/** The virtual files first (`Map` of absolute path to text), the disk for the rest. */
export function filesOver(files) {
  const spelled = (fileName) => path.resolve(fileName).split(path.sep).join('/');
  const served = new Map([...files].map(([fileName, text]) => [spelled(fileName), text]));
  return {
    read: (fileName) => {
      const text = served.get(spelled(fileName));
      if (text !== undefined) return text;
      try {
        return readFileSync(fileName, 'utf8');
      } catch {
        return undefined;
      }
    },
    exists: (fileName) => {
      if (served.has(spelled(fileName))) return true;
      try {
        return statSync(fileName).isFile();
      } catch {
        return false;
      }
    },
  };
}

/** One program, one view; the caller closes it (`view.close()`). */
export function openView(binding, { files, roots, options }) {
  return binding.openView({ options, fileNames: [...(roots ?? files.keys())] }, filesOver(files));
}
