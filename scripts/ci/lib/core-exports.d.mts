/** The sorted export names (values and types) of one entry file. */
export function exportsOf(entryFile: string): string[];

/** Messages that name the entry and the name: one per name exported but not stored, one per name stored but not exported. */
export function compareExports(entry: string, actual: readonly string[], stored: readonly string[]): string[];
