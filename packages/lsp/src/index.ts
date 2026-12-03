import type * as ts from 'typescript';
import { Analyzer, textCallsResolve } from '@djodjonx/neosyringe-core/analyzer';
import { toTsDiagnostic } from './diagnostic';
import { LSPLogger } from './logger';
import { TSContext, checkTypeScript, unsupportedTypeScriptMessage } from '@djodjonx/neosyringe-core/context';

/** What the plugin reads of `ts.server.PluginCreateInfo`: the language service, and the project when tsserver has one. */
export interface PluginInfo {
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
      messageText: unsupportedTypeScriptMessage(ts.version),
      category: ts.DiagnosticCategory.Error,
      code: 9994,
    });
    return prior;
  };
  return proxy;
}

/** One diagnostic when the analysis still throws. The range is the error's own when it names this file. */
function analysisFailedDiagnostic(
  ts: typeof import('typescript'),
  error: unknown,
  sourceFile: ts.SourceFile,
): ts.Diagnostic {
  const message = error instanceof Error ? error.message : String(error);
  let start = 0;
  let length = 1;
  if (typeof error === 'object' && error !== null) {
    const positioned = error as { fileName?: unknown; line?: unknown; character?: unknown; endOffset?: unknown };
    if (
      positioned.fileName === sourceFile.fileName
      && typeof positioned.line === 'number'
      && typeof positioned.character === 'number'
    ) {
      start = sourceFile.getPositionOfLineAndCharacter(positioned.line, positioned.character);
      const end = typeof positioned.endOffset === 'number' ? positioned.endOffset : start + 1;
      length = Math.max(1, end - start);
    }
  }
  return {
    file: sourceFile,
    start,
    length,
    messageText: `[NeoSyringe] analysis failed: ${message}`,
    category: ts.DiagnosticCategory.Error,
    code: 9999,
  };
}

function init(modules: { typescript: typeof import('typescript') }) {
  const ts = modules.typescript;
  const typescriptSupport = checkTypeScript(ts.version);
  if (typescriptSupport !== 'unsupported') TSContext.ts = ts;
  let loggedUnsupportedTypeScript = false;

  function create(info: PluginInfo) {
    if (typescriptSupport === 'unsupported') {
      if (!loggedUnsupportedTypeScript) {
        loggedUnsupportedTypeScript = true;
        new LSPLogger(info.project?.projectService?.logger).error(unsupportedTypeScriptMessage(ts.version));
      }
      return typescriptUnsupportedProxy(ts, info);
    }
    // Set the project root so HashUtils produces identical token IDs to the build plugin.
    // tsserver loads this module once and calls `create` once per project: the analysis below runs under the root of
    // the project that created this service, not under whichever project called `create` last.
    const projectRoot = info.project?.getCurrentDirectory?.();
    if (projectRoot) {
      TSContext.projectRoot = projectRoot;
    }
    const logger = new LSPLogger(info.project?.projectService?.logger);

    // Cache the Analyzer per program instance — programs change when files are modified,
    // so this avoids rebuilding the full analyzer on every keystroke.
    let cachedProgram: ts.Program | undefined;
    let cachedAnalyzer: Analyzer | undefined;

    function getAnalyzer(program: ts.Program): Analyzer {
      if (program !== cachedProgram) {
        cachedProgram = program;
        cachedAnalyzer = new Analyzer(program);
      }
      return cachedAnalyzer!;
    }

    const proxy: ts.LanguageService = Object.create(null);
    for (const k of Object.keys(info.languageService) as Array<keyof ts.LanguageService>) {
      const x = info.languageService[k];
      // @ts-expect-error - dynamic proxy
      proxy[k] = (...args: Array<unknown>) => x.apply(info.languageService, args);
    }

    proxy.getSemanticDiagnostics = (fileName) => {
      const prior = info.languageService.getSemanticDiagnostics(fileName);
      return projectRoot ? TSContext.runWithProjectRoot(projectRoot, () => analyse(fileName, prior)) : analyse(fileName, prior);
    };

    function analyse(fileName: string, prior: ts.Diagnostic[]): ts.Diagnostic[] {
      const program = info.languageService.getProgram();
      if (!program) return prior;

      const sourceFile = program.getSourceFile(fileName);
      if (!sourceFile) return prior;

      const text = sourceFile.getText();
      if (
        !text.includes('defineBuilderConfig')
        && !text.includes('definePartialConfig')
        && !textCallsResolve(text)
      ) return prior;

      try {
        const analyzer = getAnalyzer(program);

        // Modular validation: duplicates, type mismatches, missing dependencies, cycles
        const result = analyzer.extractForFile(fileName);
        for (const error of result.errors) {
          const nodeFile = error.node.getSourceFile();
          const targetFile = nodeFile?.fileName === fileName ? nodeFile : sourceFile;
          prior.push(toTsDiagnostic(ts, error, targetFile));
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
