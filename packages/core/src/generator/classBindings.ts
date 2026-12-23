import type { ClassReference, DependencyGraph, DependencyNode } from '../model/graph';
import { normalizeFile } from './origins';

/** How a class of the graph is named: its default export, the binding of the container's own file, its declared name. */

/**
 * The classes a registration names under a local name that is not the name they export: a default export, keyed by the
 * identity of the class. InjectionParser captures the local name (e.g. "Auth" from `import Auth from './AuthService'`)
 * before resolveSymbol() follows the alias chain and loses it.
 */
export function indexDefaultExports(retained: DependencyGraph): Map<string, ClassReference> {
  const defaultExports = new Map<string, ClassReference>();
  const indexLocalNames = (node: DependencyNode) => {
    const { implementationClass, implementationLocalName, tokenClass, tokenLocalName } = node.service;
    if (implementationClass && implementationLocalName) defaultExports.set(implementationClass.id, implementationClass);
    if (tokenClass && tokenLocalName) defaultExports.set(tokenClass.id, tokenClass);
  };
  for (const node of retained.nodes.values()) indexLocalNames(node);
  if (retained.multiNodes) {
    for (const nodes of retained.multiNodes.values()) nodes.forEach(indexLocalNames);
  }
  return defaultExports;
}

/** What the registrations of the container's own file bind, and the classes that file does not bind. */
export function bindingsOf(
  retained: DependencyGraph,
  containerFile: string | undefined,
): { bindingById: Map<string, string>; unboundIds: Set<string> } {
  // The container's own file, and what it binds. The generated code is written into this file, so a bare
  // identifier is right only for a name this file owns: the local binding the registration wrote
  // (`import { Logger as Renamed }` is `Renamed`, never `Logger`). A class that a partial of another file
  // registers, or that a registration reaches through a namespace import (`deps.Logger`), has no binding
  // here: the output imports its file and reads the export from the namespace.
  const bindingById = new Map<string, string>();
  const unboundIds = new Set<string>();
  const indexBindings = (node: DependencyNode) => {
    const { implementationClass, implementationBinding, tokenClass, tokenBinding } = node.service;
    const registeredIn = normalizeFile(node.service.registrationOrigin?.file);
    // A hand-built graph has no origin to read: its names are taken as written.
    const readable = registeredIn !== undefined;
    const here = !readable || containerFile === undefined || registeredIn === containerFile;
    const note = (reference: ClassReference | undefined, binding: string | undefined) => {
      if (!reference) return;
      if (here && binding !== undefined) {
        if (!bindingById.has(reference.id)) bindingById.set(reference.id, binding);
      } else if (readable) {
        unboundIds.add(reference.id);
      }
    };
    note(implementationClass, implementationBinding);
    note(tokenClass, tokenBinding);
  };
  for (const node of retained.nodes.values()) indexBindings(node);
  if (retained.multiNodes) {
    for (const nodes of retained.multiNodes.values()) nodes.forEach(indexBindings);
  }
  return { bindingById, unboundIds };
}

/**
 * Returns a usable identifier name for a class in the context of direct symbol names
 * (useDirectSymbolNames = true, i.e. the build plugin path where generated code is inlined).
 *
 * When a class is imported as a default export (`import Auth from './AuthService'`), TypeScript
 * resolves the symbol to the `"default"` export symbol: a reserved word that cannot appear
 * as an identifier in `new default(...)`. The name to emit is then the name written at the declaration
 * (`AuthService`), which the analysis recorded in `declaredName`. A default export with no such name keeps `default`.
 *
 * @example
 * // export default class AuthService {}
 * // import Auth from './AuthService'
 * // reference.name === 'default', reference.declaredName === 'AuthService'
 * nameOf(reference) // → 'AuthService'
 */
export function nameOf(reference: ClassReference): string {
  if (reference.name !== 'default') return reference.name;
  return reference.declaredName ?? reference.name;
}
