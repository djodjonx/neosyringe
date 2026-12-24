import { box, countOf, headOf, rack, type Look } from './boxes';
import { act, h, icon, plural } from './html';
import { crossingsOf, pathOf, pictureOf, type Edge, type Sizes, type Spot } from './layout';
import { chain, nobodyAsks, reach, type Family, type Item, type Model } from './model';
import type { Route } from './route';
import { search } from './search';
import { labelOf, sectionsOf, type Section } from './sections';

/** What the map shows: boxes and all their lines, one frame per folder around a service, or every box by folder. */
export type View =
  | { kind: 'picture'; ids: string[]; edges: Edge[]; note?: string }
  | { kind: 'frames'; item: Item }
  | { kind: 'grid'; keep?: ReadonlySet<string> };

/** The boxes that fit with all their lines around one service. */
const WHOLE_PATH = 30;
/** The neighbours of one side drawn one by one. Above, a frame holds them. */
const FEW = 8;
/** Above this many services the folders are closed until the reader opens one. */
const OPEN_FOLDERS = 300;

const edgesOf = (model: Model, ids: readonly string[]): Edge[] => {
  const known = new Set(ids);
  return ids.flatMap((id) => (model.items.get(id)?.needs ?? []).filter((needed) => known.has(needed)).map((needed): Edge => [id, needed]));
};

/** `related`: only the services linked to the selected one. */
export function viewOf(route: Route, family: Family, model: Model, related: boolean, query: string): View {
  if (query !== '') return family.small ? whole(family, model) : { kind: 'grid', keep: found(family, query) };
  if (route.page === 'path') {
    const ids = (chain(model, route.from, route.to) ?? chain(model, route.to, route.from))?.ids ?? [route.from, route.to];
    return { kind: 'picture', ids, edges: ids.slice(1).map((id, index): Edge => [ids[index] ?? '', id]).filter(([from, to]) => model.items.get(from)?.needs.includes(to)) };
  }
  if (route.page === 'unused') return { kind: 'grid', keep: new Set(nobodyAsks(family).map(({ id }) => id)) };
  const item = route.page === 'service' ? model.items.get(route.item) : undefined;
  if (item !== undefined && related) return around(item, model);
  return family.small ? whole(family, model) : { kind: 'grid' };
}

function whole(family: Family, model: Model): View {
  const ids = family.items.map(({ id }) => id);
  return { kind: 'picture', ids, edges: edgesOf(model, ids) };
}

/** The whole path when it fits, else the direct links. */
function around(item: Item, model: Model): View {
  const all = new Set([item.id, ...reach(model, item.id, 'users'), ...reach(model, item.id, 'needs')]);
  if (all.size <= WHOLE_PATH) return { kind: 'picture', ids: [...all], edges: edgesOf(model, [...all]) };
  if (item.users.length > FEW || item.needs.length > FEW) return { kind: 'frames', item };
  const ids = [...new Set([item.id, ...item.users, ...item.needs])];
  return { kind: 'picture', ids, edges: edgesOf(model, ids), note: `Direct links only. The whole path has ${plural(all.size, 'service')}.` };
}

const found = (family: Family, query: string): Set<string> => new Set(search([family], query).map(({ id }) => id));

/** How the boxes of a page look: the selection and its path, or what the search found. */
export function lookOf(route: Route, family: Family, model: Model, query: string): Look {
  const stopped = new Set(family.causes.flatMap((cause) => (cause.item === undefined || cause.severity !== 'error' ? [] : (model.items.get(cause.item)?.users ?? []))));
  if (query !== '') {
    const hits = found(family, query);
    return { near: new Set(), dim: (id) => !hits.has(id), stopped };
  }
  const item = route.page === 'service' ? model.items.get(route.item) : undefined;
  if (item === undefined) return { near: new Set(), dim: () => false, stopped };
  const path = new Set([item.id, ...reach(model, item.id, 'users'), ...reach(model, item.id, 'needs')]);
  return { selected: item.id, near: new Set([...item.users, ...item.needs]), dim: (id) => !path.has(id), stopped };
}

// ---- boxes and lines

export interface Drawn {
  html: string;
  height: number;
  spots: Map<string, Spot>;
  /** The top of each band, and where it ends. */
  bands: Array<{ id: string; top: number; bottom: number }>;
}

/** The picture of a view for a pane of `room.width` pixels. The page puts each box at its spot. */
export function drawPicture(view: Extract<View, { kind: 'picture' }>, family: Family, model: Model, look: Look, room: { width: number; sizes: Sizes }): Drawn {
  const items = view.ids.flatMap((id) => model.items.get(id) ?? []);
  const picture = pictureOf(items.map(({ id, band }) => ({ id, band })), view.edges, family.bands.map(({ id }) => id), room.width, room.sizes);
  const { selected } = look;
  const up = selected === undefined ? new Set<string>() : new Set([selected, ...reach(model, selected, 'users')]);
  const down = selected === undefined ? new Set<string>() : new Set([selected, ...reach(model, selected, 'needs')]);
  const isLit = ([from, to]: Edge): boolean => (up.has(from) && up.has(to)) || (down.has(from) && down.has(to));
  const stateOf = (edge: Edge): string => (model.items.get(edge[1])?.state === 'missing' ? 'lost' : isLit(edge) ? 'lit' : selected !== undefined || look.dim(edge[0]) || look.dim(edge[1]) ? 'dim' : '');
  const tops = picture.bands.slice(1).map(({ top }) => top);
  const ports = new Map<string, boolean>();
  const lines = picture.lines.map(({ edge, points }) => {
    const state = stateOf(edge);
    for (const [x, y] of crossingsOf(points, tops)) ports.set(`cx="${x}" cy="${y}"`, (ports.get(`cx="${x}" cy="${y}"`) ?? false) || state === 'lit');
    return { state, path: `<path class="ln ${state}" data-line="${h(edge.join('\n>\n'))}" d="${pathOf(points)}" marker-end="url(#tip-${state === '' ? 'rest' : state})"/>` };
  });
  // What the reader looks at is drawn last, over the rest.
  const layers = ['dim', '', 'lit', 'lost'].flatMap((state) => lines.filter((line) => line.state === state).map(({ path }) => path));
  const bands = picture.bands.map(({ id, top }, index) => ({ id, top, bottom: picture.bands[index + 1]?.top ?? picture.height }));
  const heads = bands.map(({ id }) => {
    const band = model.bands.get(id);
    return `<div class="lane" data-lane="${h(id)}"><h2>${band === undefined ? '' : headOf(band, model)}</h2></div>`;
  });
  return {
    html: `${heads.join('')}<svg aria-hidden="true">${TIPS}${layers.join('')}${[...ports].map(([at, lit]) => `<circle class="port${lit ? ' lit' : ''}" ${at} r="3.5"/>`).join('')}</svg>${items.map((item) => box(item, look)).join('')}`,
    height: picture.height,
    spots: picture.spots,
    bands,
  };
}

const TIPS = `<defs>${['rest', 'dim', 'lit', 'lost'].map((name) => `<marker id="tip-${name}" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto"><path class="tip ${name}" d="M0 .5 7.5 4 0 7.5z"/></marker>`).join('')}</defs>`;

// ---- a service with many neighbours

/** One frame per folder above and below the service, and one line to each. The page draws the lines once the frames have their size. */
export function drawFrames(item: Item, family: Family, model: Model, look: Look): string {
  const side = (ids: readonly string[], name: string, key: 'users' | 'needs'): string => {
    const items = ids.flatMap((id) => model.items.get(id) ?? []);
    return items.length === 0 ? '' : `<h3>${name} <span>${items.length}</span></h3><div data-side="${key}">${framesOf(items, item.band, family, model, { ...look, selected: item.id, near: new Set(), dim: () => false, stopped: new Set() })}</div>`;
  };
  return `<div class="frames"><svg aria-hidden="true"></svg>${side(item.users, 'Used by', 'users')}<div class="centre">${box(item, look)}</div>${side(item.needs, 'Needs', 'needs')}</div>`;
}

interface Frame {
  title: string;
  above: string;
  band: string;
  items: Item[];
  lost?: true;
}

const ENOUGH_FRAMES = 6;

function framesOf(items: readonly Item[], home: string, family: Family, model: Model, look: Look): string {
  const lost = items.filter((item) => item.state === 'missing');
  const frames: Frame[] = lost.length === 0 ? [] : [{ title: 'not registered', above: '', band: home, items: lost, lost: true }];
  for (const band of family.bands) {
    const own = items.filter((item) => item.band === band.id && item.state !== 'missing');
    if (own.length === 0) continue;
    if (band.outside) frames.push({ title: band.name, above: '', band: band.id, items: own });
    else frames.push(...byFolder(own, family, band.id));
  }
  return frames.map((frame) => {
    const where = frame.band === home || model.bands.get(frame.band)?.outside ? '' : ` in ${model.bands.get(frame.band)?.name ?? ''}`;
    return `<section class="frame${frame.lost ? ' lost' : ''}"><h4><b>${h(frame.title)}</b>${frame.above === '' ? '' : ` <span>${h(frame.above)}</span>`} <span>${frame.items.length}${h(where)}</span></h4>${rack(frame.items, look)}</section>`;
  }).join('');
}

function byFolder(items: readonly Item[], family: Family, band: string): Frame[] {
  const sections = sectionsOf(band, family.items);
  const wanted = new Set(items.map(({ id }) => id));
  const named = sections.flatMap((section): Frame[] => {
    const inside = section.items.filter(({ id }) => wanted.has(id));
    // Several small folders under one title would hide where a neighbour is.
    const groups = section.small === undefined ? [{ path: section.path, items: inside }] : [...new Set(inside.map(({ dir }) => dir))].map((path) => ({ path, items: inside.filter(({ dir }) => dir === path) }));
    return groups.filter((group) => group.items.length > 0).map((group) => {
      const { name, above } = labelOf(group, sections);
      return { title: name, above, band, items: group.items };
    });
  }).sort((left, right) => right.items.length - left.items.length);
  const few = named.filter((frame) => frame.items.length < 4);
  if (named.length <= ENOUGH_FRAMES || few.length < 3) return named;
  return [...named.filter((frame) => !few.includes(frame)), { title: `${few.length} other folders`, above: '', band, items: few.flatMap((frame) => frame.items) }];
}

// ---- every service, by folder

/** `opened`: the sections the reader opened or closed. The others follow the size of the container. */
export function drawGrid(view: Extract<View, { kind: 'grid' }>, family: Family, model: Model, look: Look, opened: ReadonlyMap<string, boolean>): string {
  const { keep } = view;
  const kept = (items: readonly Item[]): Item[] => (keep === undefined ? [...items] : items.filter(({ id }) => keep.has(id)));
  const bands = family.bands.map((band) => {
    const bare = kept(family.items.filter((item) => item.band === band.id && item.state !== 'registered'));
    const sections = sectionsOf(band.id, family.items);
    const parts = sections.map((section) => {
      const items = kept(section.items);
      const open = keep !== undefined || (opened.get(section.id) ?? (family.items.length <= OPEN_FOLDERS || section.items.some(({ id }) => id === look.selected)));
      return items.length === 0 ? '' : sectionHtml(section, sections, items, open, look);
    }).join('');
    if (parts === '' && bare.length === 0) return keep === undefined ? `<section class="band" data-lane="${h(band.id)}"><h2>${headOf(band, model)}</h2><p class="none">Registers nothing yet.</p></section>` : '';
    return `<section class="band" data-lane="${h(band.id)}"><h2>${headOf(band, model)}<span class="end">${countOf(family, band)}</span></h2>${bare.length === 0 ? '' : rack(bare, look)}${parts}</section>`;
  }).join('');
  return bands;
}

/** With more folders, two names at the end of each line say too little to be worth the room. */
const FEW_SECTIONS = 12;

function sectionHtml(section: Section, all: readonly Section[], items: readonly Item[], open: boolean, look: Look): string {
  const { name, above } = labelOf(section, all);
  const related = items.filter(({ id }) => look.near.has(id)).length;
  const needs = all.length <= FEW_SECTIONS && items.length === section.items.length ? [...new Set(section.needs.map((other) => labelOf(other, all).name))].join(', ') : '';
  return `<section class="sec"><h3><button class="fold" ${act('section', section.id)} aria-expanded="${open}" title="${h(section.path)}">${icon(open ? 'open' : 'shut')}<b>${h(name)}</b><span>${items.length === section.items.length ? items.length : `${items.length} of ${section.items.length}`}</span>${above === '' ? '' : `<span class="cut">${h(above)}</span>`}${related === 0 ? '' : `<span class="hit">${related} related</span>`}${needs === '' ? '' : `<span class="end">needs ${h(needs)}</span>`}</button></h3>${open ? rack(items, look) : ''}</section>`;
}
