import type * as ts from 'typescript';
import type { ClassicOptions, ClassicResolutionMode, Compiler } from './types';

/** The two ways a binding asks the compiler for the file of a specifier, each one read of the compiler. */

/** What the compiler answers for one specifier. */
export function resolveName(
  compiler: Compiler,
  specifier: string,
  fromFile: string,
  how: {
    options: ClassicOptions;
    host: ts.ModuleResolutionHost;
    mode?: ClassicResolutionMode;
    cache?: ts.ModuleResolutionCache;
    redirected?: ts.ResolvedProjectReference;
  },
): ts.ResolvedModuleWithFailedLookupLocations {
  return compiler.resolveModuleName(specifier, fromFile, how.options, how.host, how.cache, how.redirected, how.mode);
}

/** Makes `host` resolve each import of a program with `resolve`, in the mode the import is written in. */
export function resolveLiterals(
  compiler: Compiler,
  host: ts.CompilerHost,
  resolve: (
    specifier: string,
    from: { fileName: string; mode: ClassicResolutionMode; redirected?: ts.ResolvedProjectReference; options: ClassicOptions },
  ) => ts.ResolvedModuleWithFailedLookupLocations,
  resolved: (fileName: string, results: readonly ts.ResolvedModuleWithFailedLookupLocations[]) => void = () => {},
): void {
  host.resolveModuleNameLiterals = (literals, containingFile, redirected, options, containingSourceFile) => {
    const results = literals.map((literal) => {
      const mode = compiler.getModeForUsageLocation(containingSourceFile, literal, options);
      return resolve(literal.text, { fileName: containingFile, mode, redirected, options });
    });
    resolved(containingFile, results);
    return results;
  };
}
