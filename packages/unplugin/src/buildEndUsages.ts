import { Analyzer, type AnalysisContext, type AnalysisError, type ValidationMode } from '@djodjonx/neosyringe-core/analyzer';
import { programOf, type ClassicProgram, type CompilerSession } from '@djodjonx/neosyringe-core/context';
import { bindingOf } from './compilerBinding';
import { closeSession, liveSession, openProjectSession, sessionRoot, type SessionState } from './session';

export interface BuildEndUsageReport {
  errors: string[];
  warnings: string[];
  /** The analysis errors behind `errors` and `warnings`, as the other consumers see them. */
  analysisErrors: AnalysisError[];
}

interface LocatedUsage {
  file: string;
  line: number;
  character: number;
  text: string;
  error: AnalysisError;
}

/**
 * Re-check resolve / resolveAll / resolveMany once every transformed file is known.
 * Warnings stay out of the build failure. The three usage codes are read from
 * `error.code`, not from the message text.
 */
export function usageErrorsAtBuildEnd(
  sourceTexts: Map<string, string>,
  state: SessionState,
  validation: ValidationMode,
  environment?: string,
): BuildEndUsageReport {
  // Hooks already use canonical keys; native-path callers must use the same keys
  // as the Program. Only allocate a copy when normalization is actually needed.
  for (const file of sourceTexts.keys()) {
    if (file.includes('\\')) {
      sourceTexts = new Map([...sourceTexts].map(([name, text]) => [name.replace(/\\/g, '/'), text]));
      break;
    }
  }
  const used = usageProgram(sourceTexts, state, environment);
  if (!used) return { errors: [], warnings: [], analysisErrors: [] };
  try {
    return usageReport(used.program, sourceTexts, { root: sessionRoot(state, used.program, environment), validation });
  } finally {
    if (used.transient) closeSession(state, used.transient);
  }
}

function usageReport(program: ClassicProgram, sourceTexts: Map<string, string>, context: AnalysisContext): BuildEndUsageReport {
  const analyzer = new Analyzer(program, context);
  const errors: LocatedUsage[] = [];
  const warnings: LocatedUsage[] = [];
  for (const sourceFile of program.getSourceFiles()) {
    if (sourceFile.isDeclarationFile) continue;
    const normalized = sourceFile.fileName.replace(/\\/g, '/');
    if (!sourceTexts.has(normalized) && !sourceTexts.has(sourceFile.fileName)) continue;
    const result = analyzer.extractForFile(sourceFile.fileName);
    for (const error of result.errors) {
      const position = sourceFile.getLineAndCharacterOfPosition(error.node.getStart(sourceFile));
      const located: LocatedUsage = {
        file: sourceFile.fileName,
        line: position.line,
        character: position.character,
        text: `${error.message} at ${sourceFile.fileName}:${position.line + 1}:${position.character + 1}`,
        error,
      };
      if (isResolutionUsageError(error)) {
        errors.push(located);
      } else if (error.severity === 'warning' && error.code === 'NEO_UNKNOWN_CONTAINER') {
        warnings.push(located);
      }
    }
  }
  sortLocated(errors);
  sortLocated(warnings);
  // The failure prints the errors in file order: the analysis errors follow the order of the texts.
  return {
    errors: errors.map((item) => item.text),
    warnings: warnings.map((item) => item.text),
    analysisErrors: [...errors, ...warnings].map((item) => item.error),
  };
}

function sortLocated(items: LocatedUsage[]): void {
  items.sort((left, right) =>
    left.file.localeCompare(right.file)
    || left.line - right.line
    || left.character - right.character
    || left.text.localeCompare(right.text),
  );
}

/** A resolve / resolveAll / resolveMany call the checker refuses. These are reported once every file is known, not per file. */
export function isResolutionUsageError(error: AnalysisError): boolean {
  if (error.severity === 'warning') return false;
  if (error.code === 'NEO_ROOT_NOT_EXPORTED') return true;
  if (error.code === 'NEO_UNKNOWN_CONTAINER') return true;
  // A multi-only constructor parameter is a registration error: it stops the transform like a constructor miss.
  if (error.code === 'NEO_MULTI_REQUIRES_RESOLVE_ALL') return error.context?.reason !== 'multi-only-parameter';
  // A token the build cannot follow, read by a resolve call: it names the container, a registration read does not.
  // Every other NEO_TOKEN_UNSUPPORTED reason is a registration error and stops the transform of its file.
  if (error.code === 'NEO_TOKEN_UNSUPPORTED') {
    return error.context?.reason === 'interface-token-unfollowed' && error.containerId !== undefined;
  }
  // Constructor misses share NEO_MISSING_PROVIDER and do not name a container.
  return error.code === 'NEO_MISSING_PROVIDER' && error.containerId !== undefined;
}

/**
 * The Program the usage check reads. A plugin that transformed files has a project session for the environment:
 * its snapshot is the Program the transforms analysed, every root and every overlay, and no second one is built.
 * It is the same Program only when every usage file is already held by the session: a file the session does not
 * hold (a file with only a `resolve(` call, which no transform analysed) is added as a root and the session builds
 * a new, incremental Program for it. Without
 * a session (a usage file with no marker file, or a caller that holds only the texts) a short-lived session
 * is built from the texts, never `ts.createProgram` on a host of its own.
 */
function usageProgram(
  sourceTexts: Map<string, string>,
  state: SessionState,
  environment: string | undefined,
): { program: ClassicProgram; transient: CompilerSession | undefined } | undefined {
  if (sourceTexts.size === 0) return undefined;
  const session = liveSession(state, environment);
  if (session) {
    for (const file of sourceTexts.keys()) session.addRoot(file);
    return { program: programOf<ClassicProgram>(session.view()), transient: undefined };
  }
  const cwd = process.cwd();
  const transient = openProjectSession(state, { root: cwd, options: state.resolved?.options ?? bindingOf().defaultOptions(), fileNames: [] }, {
    declarations: state.declarationSources,
  });
  try {
    for (const [file, text] of sourceTexts) {
      transient.update(file, text);
      transient.addRoot(file);
    }
    return { program: programOf<ClassicProgram>(transient.view()), transient };
  } catch (error) {
    closeSession(state, transient);
    throw error;
  }
}
