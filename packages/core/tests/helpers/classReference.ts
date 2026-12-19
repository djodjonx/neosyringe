import type { ClassReference } from '../../src/model/graph';

/**
 * The plain reference of a class a hand-written graph names: what the analysis writes for a class symbol. `path` is the
 * file the generated text imports it from; the id is the file and the name, so two names of one file are two classes.
 */
export function classRef(name: string, path?: string, extra: Partial<ClassReference> = {}): ClassReference {
  return path === undefined
    ? { id: `#${name}:0`, name, ...extra }
    : { id: `${path}#${name}`, name, file: path, path, classBinding: true, ...extra };
}
