import type { Syntax } from '../../compiler';
import { arrayElements, configObjectOf } from '../collectors/objectReaders';
import { originOf } from '../shared/plainFacts';
import type { ConfigGraph, LocatedError } from '../types';

/** Whether `config` writes the registration at `node`. */
function writes(config: ConfigGraph, node: LocatedError['node']): boolean {
  return [
    ...config.localInjections.values(),
    ...[...(config.multiInjections?.values() ?? [])].flat(),
    ...config.duplicates,
    ...(config.conflicts ?? []),
  ].some((info) => info.node === node);
}

/**
 * The index of the first element of the `extends` of `config` that brings the registration at `node`, at any depth.
 * None when `config` writes it, or when no partial of its links does.
 */
function bringingElement(config: ConfigGraph, all: Map<string, ConfigGraph>, node: LocatedError['node']): number | undefined {
  if (writes(config, node)) return undefined;
  const seen = new Set([config]);
  const brings = (key: string): boolean => {
    const partial = all.get(key);
    if (!partial || seen.has(partial)) return false;
    seen.add(partial);
    return writes(partial, node) || (partial.extendsLinks ?? []).some((link) => brings(link.key));
  };
  return config.extendsLinks?.find((link) => brings(link.key))?.index;
}

/**
 * The errors of `config`, each captured transient whose singleton a partial writes with `neededBy`: the element of `extends`
 * that brings it, where the editor shows the error when the singleton is in another file.
 */
export function placeCaptures(syntax: Syntax, config: ConfigGraph, all: Map<string, ConfigGraph>, errors: LocatedError[]): LocatedError[] {
  const isCapture = (error: LocatedError): boolean => error.code === 'NEO_DISPOSABLE_TRANSIENT_CAPTURED';
  if (!errors.some(isCapture)) return errors;
  return errors.map((error) => {
    const index = isCapture(error) ? bringingElement(config, all, error.node) : undefined;
    if (index === undefined) return error;
    const argument = configObjectOf(syntax, config.node);
    const element = argument && arrayElements(syntax, argument, 'extends')?.[index];
    return element ? { ...error, neededBy: originOf(syntax, element) } : error;
  });
}
