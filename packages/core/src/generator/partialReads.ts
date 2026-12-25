import type { ClassReference, DependencyGraph, DependencyNode, PartialRead, ServiceDefinition, TokenId } from '../model/graph';
import { visitServices } from './graphReading';
import { normalizeFile } from './origins';

/**
 * What generated code reads from the partial itself. A partial is a constant of its own module, so a function, a class or a value
 * it holds is the original: it keeps the names of the file it was written in, which a copy in another file cannot import.
 */

/** `part.injections[0].provider`. `typed`: the text is type-checked by the project, where `injections` is optional. */
function partialMember(read: PartialRead, key: 'provider' | 'token' | 'useValue', typed: boolean): string {
  return typed ? `${read.binding}.injections![${read.index}]!.${key}` : `${read.binding}.injections[${read.index}].${key}`;
}

const folderOf = (file: string): string => file.slice(0, file.lastIndexOf('/') + 1);

/** True when the text of the factory, copied into `containerFile`, would read a name or a place that is not there. */
function copyLosesReads(service: ServiceDefinition, containerFile: string | undefined, typed: boolean): boolean {
  const { factoryUnbound, factoryOrigin, factoryRewrites } = service;
  if (!factoryUnbound || !factoryOrigin) return false;
  const file = normalizeFile(factoryOrigin.file) ?? '';
  if (file === containerFile) return false;
  if (factoryUnbound.place && folderOf(file) !== folderOf(containerFile ?? '')) return true;
  // A read inside a marker call (`useInterface<T>()`) is replaced by its id: it is not in the copy.
  return factoryUnbound.names.some((read) => (typed || !read.type)
    && !factoryRewrites?.some((rewrite) => rewrite.start <= read.start && read.end <= rewrite.end));
}

/**
 * The graph as the emitters read it, with the texts of the partials written for this output: a factory a copy would break is the
 * function of the partial, and on the typed path a `useValue` read passes the checks of the project.
 */
export function withPartialReads(graph: DependencyGraph, containerFile: string | undefined, typed: boolean): DependencyGraph {
  const read = (node: DependencyNode): DependencyNode => {
    const { service } = node;
    if (!service.partialRead) return node;
    if (typed && service.valueCaptureRead) {
      return { ...node, service: { ...service, valueCapture: partialMember(service.partialRead, 'useValue', typed) } };
    }
    if (service.type !== 'factory' || !copyLosesReads(service, containerFile, typed)) return node;
    const provider = partialMember(service.partialRead, 'provider', typed);
    return {
      ...node,
      service: {
        ...service,
        // The constant the function is given to is typed: it says what the function is called with and what it answers.
        factorySource: typed ? `${provider} as (...args: any[]) => any` : provider,
        factoryOrigin: undefined,
        factoryRewrites: undefined,
        factoryBindings: undefined,
      },
    };
  };
  const nodes = new Map<TokenId, DependencyNode>();
  for (const [tokenId, node] of graph.nodes) nodes.set(tokenId, read(node));
  const multiNodes = graph.multiNodes && new Map([...graph.multiNodes].map(([tokenId, list]) => [tokenId, list.map(read)]));
  return { ...graph, nodes, multiNodes };
}

/**
 * The classes no import gives and a partial registers: the text that reads each one from the partial, by class id. A class the file
 * of the container declares, or binds to a name (`bound`), is read by that name.
 */
export function partialClasses(graph: DependencyGraph, containerFile: string | undefined, bound: ReadonlyMap<string, string>, typed: boolean): Map<string, string> {
  const texts = new Map<string, string>();
  const note = (reference: ClassReference | undefined, read: PartialRead, key: 'provider' | 'token'): void => {
    if (!reference?.unimportable || texts.has(reference.id) || bound.has(reference.id)) return;
    if (normalizeFile(reference.path) === containerFile) return;
    const text = partialMember(read, key, typed);
    texts.set(reference.id, typed ? `${text} as new (...args: any[]) => unknown` : text);
  };
  visitServices(graph, ({ service }) => {
    if (!service.partialRead) return;
    note(service.implementationClass, service.partialRead, service.type === 'explicit' ? 'provider' : 'token');
    note(service.tokenClass, service.partialRead, 'token');
  });
  return texts;
}
