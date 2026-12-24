import type * as ts from 'typescript';
import { Analyzer, collectResolutionUsages, textCallsResolve } from '@djodjonx/neosyringe-core/analyzer';
import { toTsDiagnostic } from './diagnostic';
import { LSPLogger } from './logger';
import { TSContext, selectBinding } from '@djodjonx/neosyringe-core/context';

/** What the plugin reads of `ts.server.PluginCreateInfo`: the language service, and the project when tsserver has one. */
interface PluginInfo {
  languageService: ts.LanguageService;
  project?: {
    getCurrentDirectory?(): string;
    projectService?: { logger?: ts.server.Logger };
  };
}

/** The language service plus one 9994 on a file that names a container. No analyzer. */
function typescriptUnsupportedProxy(
  ts: typeof import('typescript'),
  info: PluginInfo,
  message: string,
): ts.LanguageService {
  const proxy: ts.LanguageService = Object.create(null);
  for (const k of Object.keys(info.languageService) as Array<keyof ts.LanguageService>) {
    const x = info.languageService[k];
    // @ts-expect-error - dynamic proxy
    proxy[k] = (...args: Array<unknown>) => x.apply(info.languageService, args);
  }
  proxy.getSemanticDiagnostics = (fileName) => {
    const prior = info.languageService.getSemanticDiagnostics(fileName).slice();
    const sourceFile = info.languageService.getProgram()?.getSourceFile(fileName);
    const text = sourceFile?.getText() ?? '';
    if (!sourceFile || (!text.includes('defineBuilderConfig') && !text.includes('definePartialConfig'))) return prior;
    prior.push({
      file: sourceFile,
      start: 0,
      length: 0,
      messageText: message,
      category: ts.DiagnosticCategory.Error,
      code: 9994,
    });
    return prior;
  };
  return proxy;
}

/** One diagnostic when the analysis still throws. It always covers the first character of the file. */
function analysisFailedDiagnostic(
  ts: typeof import('typescript'),
  error: unknown,
  sourceFile: ts.SourceFile,
): ts.Diagnostic {
  const message = error instanceof Error ? error.message : String(error);
  return {
    file: sourceFile,
    start: 0,
    length: 1,
    messageText: `[NeoSyringe] analysis failed: ${message}`,
    category: ts.DiagnosticCategory.Error,
    code: 9999,
  };
}

function init(modules: { typescript: typeof import('typescript') }) {
  const ts = modules.typescript;
  const selected = selectBinding({ version: ts.version, module: ts, nativeOnly: 'vscode-extension' });
  let loggedUnsupportedTypeScript = false;

  function create(info: PluginInfo) {
    if ('unsupported' in selected) {
      if (!loggedUnsupportedTypeScript) {
        loggedUnsupportedTypeScript = true;
        new LSPLogger(info.project?.projectService?.logger).error(selected.unsupported);
      }
      return typescriptUnsupportedProxy(ts, info, selected.unsupported);
    }
    // The project root makes the token ids identical to the ones of the build plugin. tsserver loads this module once and
    // calls `create` once per project: the analysis below gets the root of the project that created this service. A project
    // with no directory has no root to measure from: it is not analysed under the process directory.
    const projectRoot = info.project?.getCurrentDirectory?.();
    const logger = new LSPLogger(info.project?.projectService?.logger);

    const proxy: ts.LanguageService = Object.create(null);
    for (const k of Object.keys(info.languageService) as Array<keyof ts.LanguageService>) {
      const x = info.languageService[k];
      // @ts-expect-error - dynamic proxy
      proxy[k] = (...args: Array<unknown>) => x.apply(info.languageService, args);
    }

    proxy.getSemanticDiagnostics = (fileName) => {
      const prior = info.languageService.getSemanticDiagnostics(fileName);
      return projectRoot ? analyse(fileName, prior, projectRoot) : prior;
    };

    // The analysis reads the compiler of this language service, and only while it runs: the module the rest of the process reads is
    // not changed. The analysis of a program is shared by every analyzer on it (its view is the same object for the same program).
    function analyse(fileName: string, prior: ts.Diagnostic[], root: string): ts.Diagnostic[] {
      return TSContext.using(ts, () => analyseWith(fileName, prior, root));
    }

    function analyseWith(fileName: string, prior: ts.Diagnostic[], root: string): ts.Diagnostic[] {
      const program = info.languageService.getProgram();
      if (!program) return prior;

      const fileNamed = (name: string): ts.SourceFile | undefined => program.getSourceFile(name);
      const sourceFile = fileNamed(fileName);
      if (!sourceFile) return prior;

      const text = sourceFile.getText();
      const holdsBuilder = text.includes('defineBuilderConfig');
      const holdsPartial = text.includes('definePartialConfig');
      if (!holdsBuilder && !holdsPartial && !textCallsResolve(text)) return prior;

      try {
        // The text matched only a resolve call. Skip the project when none of them is a container.
        if (!holdsBuilder && !holdsPartial) {
          const usages = collectResolutionUsages(sourceFile, program.getTypeChecker(), { root, validation: 'strict' });
          if (usages.length === 0) return prior;
        }

        const analyzer = new Analyzer(program, { root, validation: 'strict' });

        // Modular validation: duplicates, type mismatches, missing dependencies, cycles
        const result = analyzer.extractForFile(fileName);
        for (const error of result.errors) {
          // tsserver reads a position in the requested file only: an import of another file is shown on what needs it.
          const imported = error.neededBy === undefined ? undefined : fileNamed(error.origin.file);
          prior.push(toTsDiagnostic(ts, error, sourceFile, imported === sourceFile ? undefined : imported));
        }
      } catch (e: unknown) {
        logger.error(`NeoSyringe analysis failed: ${e instanceof Error ? e.message : String(e)}`);
        prior.push(analysisFailedDiagnostic(ts, e, sourceFile));
      }

      return prior;
    }

    return proxy;
  }

  return { create };
}

export default init;
