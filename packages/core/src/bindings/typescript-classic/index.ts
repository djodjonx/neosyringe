import type {
  CompilerBinding,
  ParsedFile,
  ProgramView,
  ProjectInput,
  ResolvedProject,
  SourceFiles,
  Syntax,
} from '../../compiler';
import { createView } from './view';
import { openClassicSession } from './session';
import { readClassicConfigChain } from './configChain';
import { createSyntax } from './syntax';
import { probeOptions, resolveClassicProject } from './project';
import { classicProgramOf, resolveClassicModule } from './modules';
import type { ClassicProgram, Compiler } from './types';

export { installedCompiler } from './installed';
export { resolveClassicProject, type ClassicProject } from './project';
export type { ClassicChecker, ClassicDiagnostic, ClassicOptions, ClassicProgram, Compiler } from './types';

/** The binding of the classic compiler, and the way in from a program that is already open. */
export interface ClassicBinding extends CompilerBinding {
  viewOf(program: ClassicProgram): ProgramView;
}

/**
 * The binding for TypeScript 5.9 and 6.0. `load` gives the compiler module on the first read: a binding that was only asked
 * for its version (the tsc guard) never loads it.
 */
export function createLazyClassicBinding(version: string, load: () => Compiler): ClassicBinding {
  let compiler: Compiler | undefined;
  let syntax: Syntax | undefined;
  const loaded = (): Compiler => (compiler ??= load());
  const syntaxOf = (): Syntax => (syntax ??= createSyntax(loaded()));
  return {
    id: 'typescript-classic',
    version,
    resolveProject: (input: ProjectInput): ResolvedProject => {
      const project = resolveClassicProject(loaded(), input);
      const flatten = loaded().flattenDiagnosticMessageText;
      return {
        ...project,
        parseErrors: project.parseErrors.map((error) => ({ code: error.code, text: flatten(error.messageText, '\n') })),
      };
    },
    parseFile: (fileName: string, text: string): ParsedFile => ({
      syntax: syntaxOf(),
      root: loaded().createSourceFile(fileName, text, loaded().ScriptTarget.Latest, true),
    }),
    resolveModule: (specifier, fromFile, project, files?: SourceFiles) =>
      resolveClassicModule(loaded(), specifier, fromFile, project.options, { files }),
    openView: (project, files) => createView(loaded(), classicProgramOf(loaded(), project, files)),
    findProject: (cwd) => loaded().findConfigFile(cwd, loaded().sys.fileExists, 'tsconfig.json'),
    defaultOptions: () => probeOptions(loaded()),
    openSession: (project, files, extra) => openClassicSession(loaded(), project, files, extra),
    configChain: (configPath) => readClassicConfigChain(loaded(), configPath),
    viewOf: (program) => createView(loaded(), program),
  };
}

/** The binding for TypeScript 5.9 and 6.0. It receives the compiler module: core imports none for it. */
export function createClassicBinding(compiler: Compiler): ClassicBinding {
  return createLazyClassicBinding(compiler.version, () => compiler);
}
