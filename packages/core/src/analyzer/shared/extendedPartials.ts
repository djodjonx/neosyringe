import type { ConfigGraph } from '../types';

/** A partial a config reaches through `extends`, and the name written in the `extends` that brings it. */
export interface ExtendedPartial {
  partial: ConfigGraph;
  label: string;
}

/**
 * The partials of `extends` at every depth, each once: a partial reached twice, or partials that extend each other, never
 * loop. A partial comes after the ones it extends, as the build reads them. `listed` gives the partials one config lists.
 */
export function everyPartial(config: ConfigGraph, listed: (from: ConfigGraph) => readonly ExtendedPartial[]): ExtendedPartial[] {
  const seen = new Set<ConfigGraph>([config]);
  const found: ExtendedPartial[] = [];
  const visit = (from: ConfigGraph): void => {
    for (const entry of listed(from)) {
      if (seen.has(entry.partial)) continue;
      seen.add(entry.partial);
      visit(entry.partial);
      found.push(entry);
    }
  };
  visit(config);
  return found;
}

/**
 * The partials a config lists in `extends`, by configuration identity. The label is the text the user wrote there
 * (`shared`, `B.basePart`), the one they can search for. A builder without links keeps the names it wrote.
 */
export function listedPartials(config: ConfigGraph, allConfigs: ReadonlyMap<string, ConfigGraph>): ExtendedPartial[] {
  const found: ExtendedPartial[] = [];
  if (config.extendsLinks) {
    for (const link of config.extendsLinks) {
      const partial = allConfigs.get(link.key);
      if (partial) found.push({ partial, label: link.binding });
    }
    return found;
  }
  for (const name of config.extendsRefs) {
    const partial = partialNamed(name, allConfigs);
    if (partial) found.push({ partial, label: name });
  }
  return found;
}

/** The partial written under this variable name. */
function partialNamed(name: string, allConfigs: ReadonlyMap<string, ConfigGraph>): ConfigGraph | undefined {
  for (const config of allConfigs.values()) {
    if (config.name === name && config.type === 'partial') return config;
  }
  return undefined;
}
