import * as path from 'node:path';
import {
  containerLookupOf,
  fixHintOfError,
  toStableDiagnostic,
  type AnalysisError,
  type DependencyGraph,
  type DependencyNode,
  type SourceOrigin,
} from '@djodjonx/neosyringe-core/analyzer';
import { serializeGraph } from '@djodjonx/neosyringe-ui';
import { nameOfToken, type PanelContainer, type PanelDiagnostic, type PanelRegistration, type Place, type RegistrationKind } from './protocol';

/** The page shows a registration line, not a program: a longer text ends with an ellipsis. */
const TEXT_LIMIT = 600;

type Service = DependencyNode['service'];
type ProviderClass = NonNullable<Service['implementationClass']>;

export interface PanelInput {
  tsconfig: string;
  root: string;
  graphs: readonly DependencyGraph[];
  errors: readonly AnalysisError[];
  /** The text of a file as the analysis read it. */
  textOf: (file: string) => string | undefined;
}

/** The containers of a project and the diagnostics none of them owns, as plain data for the page. */
export function panelContainers(input: PanelInput): { containers: PanelContainer[]; diagnostics: PanelDiagnostic[] } {
  const ids = containerIds(input.tsconfig, input.graphs);
  const owner = containerLookupOf(input.graphs);
  const owned = new Map<string, PanelDiagnostic[]>();
  const diagnostics: PanelDiagnostic[] = [];
  for (const error of input.errors) {
    const key = owner(error)?.containerKey;
    const list = key === undefined ? diagnostics : (owned.get(key) ?? []);
    if (key !== undefined) owned.set(key, list);
    list.push(panelDiagnostic(error));
  }
  const lineOf = linesOf(input.textOf);
  const containers = input.graphs.map((graph) => containerOf(graph, { ...input, lineOf }, ids, owned.get(keyOf(graph)) ?? []));
  return { containers, diagnostics };
}

/** An input with the line of an offset: the lines of a file are found once, however many services it registers. */
interface Lined extends PanelInput {
  lineOf: (file: string, offset: number) => number | undefined;
}

function linesOf(textOf: PanelInput['textOf']): Lined['lineOf'] {
  const starts = new Map<string, number[]>();
  return (file, offset) => {
    let known = starts.get(file);
    if (known === undefined) {
      const text = textOf(file);
      if (text === undefined) return undefined;
      known = [0];
      for (let at = text.indexOf('\n'); at >= 0; at = text.indexOf('\n', at + 1)) known.push(at + 1);
      starts.set(file, known);
    }
    let [low, high] = [0, known.length];
    while (high - low > 1) {
      const middle = (low + high) >> 1;
      if ((known[middle] ?? 0) <= offset) low = middle;
      else high = middle;
    }
    return low + 1;
  };
}

const withLine = (line: number | undefined): { line?: number } => (line === undefined ? {} : { line });

const keyOf = (graph: DependencyGraph): string => graph.containerKey ?? graph.containerId;

/** By container key. The key of the core changes with every edit of the container: the id is the file and the variable. */
function containerIds(tsconfig: string, graphs: readonly DependencyGraph[]): Map<string, string> {
  const ids = new Map<string, string>();
  const used = new Map<string, number>();
  for (const graph of graphs) {
    const base = [tsconfig, graph.sourceFileName ?? '', graph.exportedVariableName ?? graph.containerName ?? ''].join('\n');
    const rank = used.get(base) ?? 0;
    used.set(base, rank + 1);
    ids.set(keyOf(graph), rank === 0 ? base : `${base}#${rank}`);
  }
  return ids;
}

function containerOf(graph: DependencyGraph, input: Lined, ids: ReadonlyMap<string, string>, diagnostics: PanelDiagnostic[]): PanelContainer {
  const shown = serializeGraph(graph);
  const lifecycles = new Map(shown.nodes.map((node) => [node.tokenId, node.lifecycle]));
  const parentKey = graph.borrowedRegistrations?.[0]?.containerId;
  const parent = parentKey === undefined ? undefined : ids.get(parentKey);
  const variable = graph.exportedVariableName;
  const name = graph.containerName ?? variable ?? 'container';
  const single = [...graph.nodes.values()].map((node) => ({ ...registrationOf(node, input), lifecycle: lifecycles.get(node.service.tokenId) ?? node.service.lifecycle }));
  const multi = [...(graph.multiNodes?.values() ?? [])].flat().map((node) => ({ ...registrationOf(node, input), multi: true as const }));
  return {
    id: ids.get(keyOf(graph)) ?? keyOf(graph),
    name,
    ...(variable !== undefined && variable !== name ? { variable } : {}),
    place: { file: graph.sourceFileName ?? '', start: graph.defineBuilderConfigStart ?? 0, end: graph.defineBuilderConfigEnd ?? 0 },
    ...withLine(input.lineOf(graph.sourceFileName ?? '', graph.defineBuilderConfigStart ?? 0)),
    ...(parent !== undefined ? { parent } : {}),
    registrations: [...single, ...multi],
    inherited: [...(graph.parentProvidedTokens ?? [])],
    unresolved: shown.unresolvedDependencies ?? [],
    diagnostics,
  };
}

function registrationOf(node: DependencyNode, input: Lined): PanelRegistration {
  const { service } = node;
  const provider = service.implementationClass;
  const origin = service.registrationOrigin;
  const name = nameOfToken(service.tokenId);
  const providerName = provider === undefined ? undefined : classNameOf(provider);
  return {
    token: service.tokenId,
    name,
    kind: kindOf(service),
    tokenKind: service.isInterfaceToken ? 'interface' : service.isValueToken ? 'property' : 'class',
    lifecycle: service.lifecycle,
    ...(service.isAsync ? { async: true as const } : {}),
    ...(providerName !== undefined && providerName !== name ? { provider: providerName } : {}),
    ...(provider?.path !== undefined ? { providerPlace: { file: provider.path, start: startOf(provider) } } : {}),
    source: provider?.file ?? (origin === undefined ? '' : path.relative(input.root, origin.file).replaceAll('\\', '/')),
    needs: [...node.dependencies],
    optional: [...(node.optionalDependencies ?? [])],
    ...(origin !== undefined ? { place: placeOf(origin), ...withLine(input.lineOf(origin.file, origin.start)), ...textOf(origin, input) } : {}),
  };
}

function kindOf(service: Service): RegistrationKind {
  if (service.inputSlot !== undefined) return 'input';
  if (service.type === 'factory' || service.type === 'value' || service.type === 'alias') return service.type;
  return 'class';
}

function classNameOf(provider: ProviderClass): string {
  return provider.name === 'default' ? (provider.declaredName ?? path.posix.basename(provider.file ?? '').replace(/\.[^.]+$/, '')) : provider.name;
}

/** The id of a class reference ends with `#` and the start of its declaration. */
function startOf(provider: ProviderClass): number {
  const start = Number(provider.id.slice(provider.id.lastIndexOf('#') + 1));
  return Number.isSafeInteger(start) ? start : 0;
}

function placeOf(origin: SourceOrigin): Place {
  return { file: origin.file, start: origin.start, end: origin.start + origin.length };
}

function textOf(origin: SourceOrigin, input: Lined): { text?: string } {
  const text = input.textOf(origin.file)?.slice(origin.start, origin.start + origin.length);
  if (text === undefined) return {};
  return { text: text.length > TEXT_LIMIT ? `${text.slice(0, TEXT_LIMIT)}…` : text };
}

function panelDiagnostic(error: AnalysisError): PanelDiagnostic {
  const stable = toStableDiagnostic(error);
  const hint = fixHintOfError(error);
  const token = error.context?.tokenText;
  return {
    ...(stable.code !== undefined ? { code: stable.code } : {}),
    severity: stable.severity,
    message: stable.message,
    ...(hint !== undefined ? { hint } : {}),
    ...(token !== undefined ? { token } : {}),
    chain: stable.chain ?? [],
    place: placeOf(error.origin),
    line: stable.line,
  };
}
