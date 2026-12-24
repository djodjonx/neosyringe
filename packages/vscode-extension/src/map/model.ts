import { nameOfToken, withIds, type PanelContainer, type PanelDiagnostic, type PanelProject, type PanelRegistration, type PanelState } from '../panel/protocol';

/** One line of the map: a registration, a token nobody provides, or a token of a parent the project does not declare. */
export interface Item {
  id: string;
  name: string;
  /** The class that answers, when it is not the token itself. */
  provider?: string;
  band: string;
  state: 'registered' | 'missing' | 'outside';
  registration?: PanelRegistration;
  /** The folders of the file it belongs to, relative to the project. */
  dir: string;
  needs: string[];
  users: string[];
  /** The names of the optional dependencies nobody provides. */
  absent: string[];
}

/** A container of the picture. `outside` holds what comes from a parent the project does not declare. */
export interface Band {
  id: string;
  name: string;
  parent?: string;
  container?: PanelContainer;
  outside?: true;
}

/** What went wrong once, however many diagnostics it gives. */
export interface Cause {
  id: string;
  severity: 'error' | 'warning';
  /** The missing service the cause is about. */
  item?: string;
  band?: string;
  diagnostics: PanelDiagnostic[];
}

/** The containers linked by `useContainer`, children first: one picture. */
export interface Family {
  id: string;
  name: string;
  project: string;
  bands: Band[];
  items: Item[];
  causes: Cause[];
  /** Every service has its own row. */
  small: boolean;
}

export interface Model {
  families: Family[];
  items: Map<string, Item>;
  bands: Map<string, Band>;
  familyOf: Map<string, Family>;
}

/** The number of services drawn one by one. Above it a row is a folder. */
export const SMALL = 40;

export const itemId = (container: string, registration: string): string => `${container}\n${registration}`;
export const missingId = (container: string, token: string): string => `${container}\n?${token}`;
const outsideBand = (container: string): string => `${container}\n^`;

export function modelOf(state: Pick<PanelState, 'projects'>): Model {
  const model: Model = { families: [], items: new Map(), bands: new Map(), familyOf: new Map() };
  for (const project of state.projects) {
    const byId = new Map(project.containers.map((container) => [container.id, container]));
    for (const group of groupsOf(project.containers, byId)) addFamily(model, project, group, byId);
  }
  return model;
}

/** The containers of each family, a child before its parent. */
function groupsOf(containers: readonly PanelContainer[], byId: ReadonlyMap<string, PanelContainer>): PanelContainer[][] {
  const groups = new Map<string, PanelContainer[]>();
  const depths = new Map(containers.map((container) => [container.id, ancestorsOf(container, byId).length]));
  for (const container of containers) {
    const root = ancestorsOf(container, byId).at(-1) ?? container;
    groups.set(root.id, [...(groups.get(root.id) ?? []), container]);
  }
  return [...groups.values()].map((group) => group.sort((left, right) => (depths.get(right.id) ?? 0) - (depths.get(left.id) ?? 0)));
}

/** The parents of a container, the nearest first. A cycle of parents ends where it closes. */
function ancestorsOf(container: PanelContainer, byId: ReadonlyMap<string, PanelContainer>): PanelContainer[] {
  const found: PanelContainer[] = [];
  let current = container.parent === undefined ? undefined : byId.get(container.parent);
  while (current !== undefined && current !== container && !found.includes(current)) {
    found.push(current);
    current = current.parent === undefined ? undefined : byId.get(current.parent);
  }
  return found;
}

function addFamily(model: Model, project: PanelProject, group: readonly PanelContainer[], byId: ReadonlyMap<string, PanelContainer>): void {
  const root = group.at(-1);
  if (root === undefined) return;
  const family: Family = { id: root.id, name: root.name, project: project.name, bands: [], items: [], causes: [], small: true };
  const add = (item: Item): Item => {
    family.items.push(item);
    model.items.set(item.id, item);
    return item;
  };
  for (const container of group) {
    const parent = container.parent !== undefined && byId.has(container.parent) ? container.parent : undefined;
    family.bands.push({ id: container.id, name: container.name, container, ...(parent !== undefined ? { parent } : {}) });
    for (const [id, registration] of withIds(container)) add(registeredItem(container, id, registration));
  }
  const outside = new Map<string, Band>();
  for (const container of group) link(model, container, [container, ...ancestorsOf(container, byId)], add, outside);
  for (const [child, band] of outside) {
    const below = family.bands.find((candidate) => candidate.id === child);
    if (below !== undefined && below.parent === undefined) below.parent = band.id;
  }
  family.bands.push(...outside.values());
  family.small = family.items.length <= SMALL;
  family.causes = causesOf(model, group, project.diagnostics);
  for (const band of family.bands) {
    model.bands.set(band.id, band);
    model.familyOf.set(band.id, family);
  }
  model.families.push(family);
}

function registeredItem(container: PanelContainer, id: string, registration: PanelRegistration): Item {
  return {
    id: itemId(container.id, id),
    name: registration.name,
    ...(registration.provider !== undefined ? { provider: registration.provider } : {}),
    band: container.id,
    state: 'registered',
    registration,
    dir: registration.source.split('/').slice(0, -1).join('/'),
    needs: [],
    users: [],
    absent: [],
  };
}

/** Links each registration of `line[0]` to what answers it: its own container, a parent, a parent out of the project, or nobody. */
function link(model: Model, container: PanelContainer, line: readonly PanelContainer[], add: (item: Item) => Item, outside: Map<string, Band>): void {
  const answers = line.map((candidate) => tokensOf(candidate));
  const inherited = new Set(container.inherited);
  const bare = (id: string, name: string, band: string, state: Item['state']): Item =>
    model.items.get(id) ?? add({ id, name, band, state, dir: '', needs: [], users: [], absent: [] });
  const answer = (token: string): Item[] => {
    const level = answers.findIndex((tokens) => tokens.has(token));
    if (level >= 0) return (answers[level]?.get(token) ?? []).flatMap((id) => model.items.get(id) ?? []);
    if (!inherited.has(token)) return [bare(missingId(container.id, token), nameOfToken(token), container.id, 'missing')];
    const top = line.at(-1) ?? container;
    const band = outside.get(top.id) ?? { id: outsideBand(top.id), name: 'a parent out of this project', outside: true as const };
    outside.set(top.id, band);
    return [bare(missingId(band.id, token), nameOfToken(token), band.id, 'outside')];
  };
  const provided = (token: string): boolean => inherited.has(token) || answers.some((tokens) => tokens.has(token));
  for (const [id, registration] of withIds(container)) {
    const item = model.items.get(itemId(container.id, id));
    if (item === undefined) continue;
    for (const token of new Set(registration.needs)) {
      if (registration.optional.includes(token) && !provided(token)) {
        item.absent.push(nameOfToken(token));
        continue;
      }
      for (const needed of answer(token)) {
        item.needs.push(needed.id);
        needed.users.push(item.id);
      }
    }
  }
}

/** The item ids of each token of a container: a multi token has several. */
function tokensOf(container: PanelContainer): Map<string, string[]> {
  const tokens = new Map<string, string[]>();
  for (const [id, { token }] of withIds(container)) tokens.set(token, [...(tokens.get(token) ?? []), itemId(container.id, id)]);
  return tokens;
}

/** One cause per missing service, whatever the number of its users; one per other diagnostic. The widest first. */
function causesOf(model: Model, group: readonly PanelContainer[], loose: readonly PanelDiagnostic[]): Cause[] {
  const causes = new Map<string, Cause>();
  const put = (diagnostic: PanelDiagnostic, band?: string): void => {
    const missing = band === undefined || diagnostic.token === undefined ? undefined : model.items.get(missingId(band, diagnostic.token));
    const item = diagnostic.code === 'NEO_MISSING_PROVIDER' && missing?.state === 'missing' ? missing.id : undefined;
    const id = item ?? [diagnostic.code, diagnostic.message, diagnostic.place.file, diagnostic.place.start].join('\n');
    const known = causes.get(id);
    if (known !== undefined) known.diagnostics.push(diagnostic);
    else causes.set(id, { id, severity: diagnostic.severity, diagnostics: [diagnostic], ...(item !== undefined ? { item } : {}), ...(band !== undefined ? { band } : {}) });
  };
  for (const container of group) for (const diagnostic of container.diagnostics) put(diagnostic, container.id);
  for (const diagnostic of loose) put(diagnostic);
  const weight = (cause: Cause): number => (cause.severity === 'error' ? 1e6 : 0) + cause.diagnostics.length;
  return [...causes.values()].sort((left, right) => weight(right) - weight(left));
}

/** Everything reached from an item through `key`, itself left out. */
export function reach(model: Model, id: string, key: 'needs' | 'users'): Set<string> {
  const seen = new Set([id]);
  const queue = [id];
  for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
    for (const other of model.items.get(next)?.[key] ?? []) {
      if (seen.has(other)) continue;
      seen.add(other);
      queue.push(other);
    }
  }
  seen.delete(id);
  return seen;
}

/** The shortest chain of dependencies from `from` to `to`, and how many have that length. */
export function chain(model: Model, from: string, to: string): { ids: string[]; ways: number } | undefined {
  const distance = new Map([[from, 0]]);
  const ways = new Map([[from, 1]]);
  const previous = new Map<string, string>();
  for (let level = [from]; level.length > 0 && !distance.has(to);) {
    const next: string[] = [];
    for (const id of level) {
      const step = (distance.get(id) ?? 0) + 1;
      for (const needed of model.items.get(id)?.needs ?? []) {
        if (!distance.has(needed)) {
          distance.set(needed, step);
          previous.set(needed, id);
          next.push(needed);
        }
        if (distance.get(needed) === step) ways.set(needed, (ways.get(needed) ?? 0) + (ways.get(id) ?? 0));
      }
    }
    level = next;
  }
  if (!distance.has(to)) return undefined;
  const ids = [to];
  for (let step = previous.get(to); step !== undefined; step = previous.get(step)) ids.unshift(step);
  return { ids, ways: ways.get(to) ?? 1 };
}
