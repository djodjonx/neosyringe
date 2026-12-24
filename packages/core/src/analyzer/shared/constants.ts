// packages/core/src/analyzer/shared/constants.ts

/** Name used as container ID when the variable is an `export default`. */
export const DEFAULT_EXPORT_CONTAINER_NAME = '__default__';

/**
 * The two errors a broken import causes beside the one of its token: in a tsconfig project the error of the import takes
 * their place (`unresolvedImports.ts`, which reads them back by these texts).
 */
export const UNNAMED_ALIAS_TARGET = 'useExisting must name a token: a class, useInterface<T>() or a variable that holds one.';
export const UNRESOLVED_MIXIN = 'extends an unresolved mixin';

// `FACTORY_NAME_SANITIZER` lives in `model/tokenName.ts`. This path keeps its name.
export { FACTORY_NAME_SANITIZER } from '../../model/tokenName';
