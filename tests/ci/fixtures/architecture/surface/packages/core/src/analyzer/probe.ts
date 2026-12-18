import type * as ts from 'typescript';

/** One read of one compiler member: the surface of this fixture is `analyzer Program getTypeChecker 1`. */
export function probe(program: ts.Program): ts.TypeChecker {
  return program.getTypeChecker();
}
