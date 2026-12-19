import { TSContext } from '../TSContext';
import type { Semantics, SourceFileRef, Syntax } from '../compiler';
import type { ts } from './shared/plainFacts';
import type { CompilerNode, CompilerSourceFile } from './shared/plainFacts';
import { declarationNodes } from './shared/plainFacts';

/**
 * Every name a source file declares in its module scope: variables (destructuring included, and a
 * `var` hoisted out of a block, loop or `try`), functions, classes, enums, interfaces, type
 * aliases, namespaces and imports. A generated binding injected into this file must not reuse one
 * of them.
 *
 * `around` lists positions of the file where generated text is written (a container's statement). The names declared in the
 * scopes that enclose each of them are reserved too: a local of a function that holds a container would otherwise shadow a
 * name the generated text reads from the module.
 *
 * The names are the bindings the checker holds for the file: the checker is the only source of
 * truth, there is no syntax fallback. `sourceFile` must belong to the checker's program.
 */
export function reservedNamesOf(sourceFile: CompilerSourceFile, checker: ts.TypeChecker, around: readonly number[] = []): Set<string> {
  return reservedNamesWith(TSContext.syntax(), TSContext.semantics(checker), sourceFile, around);
}

/** `reservedNamesOf` for a caller that holds the reads of its view: the file is one of that view's. */
export function reservedNamesWith(syntax: Syntax, semantics: Semantics, file: SourceFileRef, around: readonly number[] = []): Set<string> {
  const sourceFile = file as CompilerSourceFile;
  const names = new Set<string>();
  const innermostAt = (position: number): CompilerNode => {
    let found: CompilerNode = sourceFile;
    for (let descended = true; descended;) {
      descended = false;
      syntax.forEachChild(found, (child) => {
        const { start, end } = syntax.spanOf(child);
        if (!descended && start <= position && position < end) {
          found = child as CompilerNode;
          descended = true;
        }
      });
    }
    return found;
  };
  for (const location of [sourceFile, ...around.map(innermostAt)]) {
    for (const symbol of semantics.scopeSymbols(location)) {
      // The scope also holds every global of the program; only what this file declares can collide.
      if (declarationNodes(semantics, symbol).some((declaration) => syntax.sourceFileOf(declaration) === sourceFile)) names.add(semantics.nameOf(symbol));
    }
  }
  return names;
}
