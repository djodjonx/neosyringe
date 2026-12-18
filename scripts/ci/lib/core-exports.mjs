import path from 'node:path';
import * as ts from 'typescript';

/**
 * The sorted export names (values and types) of one entry file, read with the type checker.
 * `export *` and `export { x } from` are followed, so the names are those a consumer can import.
 */
export function exportsOf(entryFile) {
  const file = path.resolve(entryFile);
  const program = ts.createProgram([file], {
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    strict: true,
    skipLibCheck: true,
    noEmit: true,
    types: [],
  });
  const source = program.getSourceFile(file);
  if (source === undefined) throw new Error(`core-exports: cannot read ${entryFile}`);
  const checker = program.getTypeChecker();
  const moduleSymbol = checker.getSymbolAtLocation(source);
  if (moduleSymbol === undefined) return [];
  return checker
    .getExportsOfModule(moduleSymbol)
    .map((symbol) => symbol.getName())
    .sort();
}

/**
 * One message per difference, on one side only: a name the entry exports and the list lacks, then a name the list holds
 * and the entry no longer exports. Each message holds the entry and the name.
 */
export function compareExports(entry, actual, stored) {
  const listed = new Set(stored);
  const exported = new Set(actual);
  const added = [...exported].filter((name) => !listed.has(name)).sort();
  const gone = [...listed].filter((name) => !exported.has(name)).sort();
  return [
    ...added.map((name) => `${entry}: "${name}" is exported but not in core-exports.json`),
    ...gone.map((name) => `${entry}: "${name}" is in core-exports.json but not exported`),
  ];
}
