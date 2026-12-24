import type { PanelFailure, PanelRegistration, PanelState } from '../panel/protocol';
import { causeBody, errorBlock, failuresBlock, isMissing, placeValue } from './errors';
import { across, itemsIn, labelOf, split, type Folder } from './folders';
import { act, block, button, DOWN, fold, grid, h, icon, iconOf, lane, num, plural, wrap } from './html';
import { chain, reach, SMALL, type Band, type Family, type Item, type Model } from './model';
import type { Route } from './route';
import { pictureOf, type Picture, type Row } from './rows';

/** What a page needs besides its route. */
export interface Context {
  model: Model;
  failures: readonly PanelFailure[];
  /** The lists the reader left open on this page. */
  open: ReadonlySet<string>;
}

/** The neighbours listed one by one. More of them are grouped by folder. */
const FEW = 9;
const FOLDERS_SHOWN = 6;

const present = <T>(value: T | undefined): value is T => value !== undefined;
const itemsOf = (model: Model, ids: readonly string[]): Item[] => ids.map((id) => model.items.get(id)).filter(present);
const isLent = (item: Item, model: Model): boolean => itemsOf(model, item.users).some((user) => user.band !== item.band);

export const folderValue = (band: string, folder: Pick<Folder, 'path' | 'own'>): string => JSON.stringify([band, folder.path, folder.own]);

export function pageOf(route: Route, context: Context): string {
  switch (route.page) {
    case 'home': return home(context);
    case 'map': return map(route.family, context);
    case 'service': return service(route.item, context);
    case 'folder': return folder(route, context);
    case 'path': return path(route.from, route.to, context);
    case 'unused': return unused(route.family, context);
  }
}

/** A service in a list. `count` is what the number at its end counts. */
function itemRow(item: Item, count?: { of: number; word: string }): string {
  const note = item.state === 'missing' ? 'not registered' : item.state === 'outside' ? 'from a parent' : (item.provider ?? '');
  const end = count === undefined ? '' : `<em title="${plural(count.of, count.word)}">${num(count.of)}</em>`;
  return `<button class="row${item.state === 'missing' ? ' bad' : ''}" ${act('service', item.id)}>${iconOf(item)}<span>${wrap(item.name)}${note === '' ? '' : ` <small>${wrap(note)}</small>`}</span>${end}</button>`;
}

const folderRow = (band: string, shown: Pick<Folder, 'path' | 'own'>, label: string, count: number): string =>
  `<button class="row" ${act('folder', folderValue(band, shown))}>${icon('folder')}<span>${label}</span><em>${num(count)}</em></button>`;

function bandHead(band: Band, family: Family, model: Model): string {
  if (band.outside) return `<h2>${h(band.name)}</h2>`;
  const own = family.items.filter((item) => item.band === band.id && item.state === 'registered');
  const parent = band.parent === undefined ? undefined : model.bands.get(band.parent);
  const lent = new Set(own.flatMap((item) => itemsOf(model, item.needs).filter((needed) => needed.band !== band.id).map((needed) => needed.id))).size;
  return `<h2>${h(band.name)} <span>${plural(own.length, 'service')}${parent === undefined ? '' : `, borrows ${num(lent)} from ${h(parent.name)}`}</span></h2>`;
}

// ---- the list of all the containers

function home({ model, failures, open }: Context): string {
  if (model.families.length === 0) return failuresBlock(failures, open) + (failures.length === 0 ? NOTHING : '');
  const projects = [...new Set(model.families.map((family) => family.project))];
  const total = model.families.reduce((sum, family) => sum + family.bands.filter((band) => !band.outside).length, 0);
  return `${failuresBlock(failures, open)}<div class="blk"><h3 data-first tabindex="-1">${plural(total, 'container')}</h3></div>${projects.map((project) => {
    const rows = grid(model.families.filter((family) => family.project === project).map(familyRow));
    return projects.length > 1 ? block(wrap(project), rows) : `<div class="blk">${rows}</div>`;
  }).join('')}`;
}

function familyRow(family: Family): string {
  const errors = family.causes.filter((cause) => cause.severity === 'error').length;
  const children = family.bands.filter((band) => !band.outside && band.id !== family.id).map((band) => band.name);
  const file = family.bands.find((band) => band.id === family.id)?.container?.place.file.split('/').slice(-2).join('/') ?? '';
  const count = family.items.filter((item) => item.state === 'registered').length;
  const note = [children.length > 0 ? `with ${children.slice(0, 3).join(', ')}${children.length > 3 ? ` and ${children.length - 3} more` : ''}` : '', file].filter((part) => part !== '').join(', ');
  return `<button class="row${errors > 0 ? ' bad' : ''}" ${act('map', family.id)}>${icon(errors > 0 ? 'error' : 'container')}<span>${wrap(family.name)} <small>${wrap(note)}${errors > 0 ? `, ${num(errors)} to fix` : ''}</small></span><em title="${plural(count, 'service')}">${num(count)}</em></button>`;
}

const NOTHING = `<div class="blk"><h3 data-first tabindex="-1">No containers found</h3><p>No <code>defineBuilderConfig</code> call in the TypeScript projects of this workspace. A container looks like this:</p><pre>import { defineBuilderConfig } from '@djodjonx/neosyringe';

export const container = defineBuilderConfig({
  injections: [{ token: UserService }],
});</pre><p class="acts">${button('Analyse again', 'refresh', '', true)}<a class="lnk" href="https://djodjonx.github.io/neosyringe/guide/quick-start">Quick start</a></p></div>`;

export const problemPage = (state: PanelState): string =>
  `<section class="err"><h3 class="bad" data-first tabindex="-1">${icon('error')}<span>The analysis stopped</span></h3><pre>${h(state.problem ?? '')}</pre><p class="acts">${button('Analyse again', 'refresh', '', true)}</p></section>`;

// ---- the map

function map(id: string, { model, failures, open }: Context): string {
  const family = model.familyOf.get(id);
  if (family === undefined) return '';
  return failuresBlock(failures, open) + errorBlock(family, model, open) + (family.small ? '' : mostUsed(family)) + picture(family, model);
}

const nobodyAsks = (family: Family): Item[] => family.items.filter((item) => item.state === 'registered' && item.users.length === 0);

function mostUsed(family: Family): string {
  const top = family.items.filter((item) => item.state === 'registered').sort((left, right) => right.users.length - left.users.length).slice(0, 4);
  return `<section class="tops"><h3 data-first tabindex="-1">Most used</h3>${grid(top.map((item) => itemRow(item, { of: item.users.length, word: 'user' })))}${button(`${plural(nobodyAsks(family).length, 'service')} that no service asks for`, 'unused', family.id)}</section>`;
}

function picture(family: Family, model: Model): string {
  const drawing = pictureOf(family);
  if (drawing.rows.length === 0) return `<div class="blk"><p class="none" data-first tabindex="-1">${h(family.name)} registers nothing yet.</p></div>`;
  const head = family.small
    ? 'An arc goes from a service to what it needs. Select a service to see its links.'
    : `${drawing.links.length > drawing.drawn ? `The ${drawing.drawn} largest of ${num(drawing.links.length)} links between folders. ` : ''}The wider the arc, the more dependencies. Select a folder to see its links.`;
  const bands = family.bands.map((band) => `<section class="band" data-band="${h(band.id)}">${bandHead(band, family, model)}${drawing.rows.filter((row) => row.band === band.id).map((row) => mapRow(row, drawing, family, model)).join('')}</section>`);
  return `<p class="key">${head}</p><div class="map" data-map="${h(family.id)}">${bands.join('')}<svg aria-hidden="true"></svg></div>`;
}

/** The text at the end of a row when nothing is selected. */
export function restOf(row: Row, model: Model): string {
  if (row.folder !== undefined) return num(row.folder.items.length);
  if (row.item?.state === 'missing') return 'not registered';
  return row.item !== undefined && row.item.state === 'registered' && isLent(row.item, model) ? 'borrowed' : '';
}

/** The registrations of a multi token have one name: the class tells them apart. */
export function nameOfRow({ item, folder: shown }: Row): string {
  if (item === undefined) return labelOf(shown ?? { path: '', own: false });
  return item.registration?.multi ? `${item.name} (${item.provider ?? item.name})` : item.name;
}

function mapRow(row: Row, drawing: Picture, family: Family, model: Model): string {
  const name = nameOfRow(row);
  const rest = restOf(row, model);
  const users = drawing.links.filter((link) => link.to === row.id).length;
  const needs = drawing.links.filter((link) => link.from === row.id).length;
  const unit = family.small ? 'service' : 'folder';
  const count = row.folder === undefined ? rest : plural(row.folder.items.length, 'service');
  const label = [name, count, `used by ${plural(users, unit)}`, `needs ${plural(needs, unit)}`].filter((part) => part !== '').join(', ');
  const open = row.item !== undefined ? act('service', row.item.id, `open:${row.id}`) : act('folder', folderValue(row.band, row.folder ?? { path: '', own: false }), `open:${row.id}`);
  return `<div class="fr${row.item?.state === 'missing' ? ' bad' : ''}" data-row="${h(row.id)}"><button class="pick" aria-pressed="false" ${act('pick', row.id)} title="${h(name)}" aria-label="${h(label)}">${row.item !== undefined ? iconOf(row.item) : icon('folder')}<span class="nm"><bdi>${h(name)}</bdi></span><em>${rest}</em></button><button class="lnk opn" hidden ${open} aria-label="Open ${h(name)}">Open</button></div>`;
}

// ---- a service

function service(id: string, context: Context): string {
  const { model, open } = context;
  const item = model.items.get(id);
  const family = item && model.familyOf.get(item.band);
  if (item === undefined || family === undefined) return '';
  const users = itemsOf(model, item.users);
  const needs = itemsOf(model, item.needs);
  return family.bands.map((band) => {
    const above = users.filter((user) => user.band === band.id);
    const below = needs.filter((needed) => needed.band === band.id);
    const own = band.id === item.band;
    const absent = own && item.absent.length > 0 ? `<p class="none">${item.absent.map(wrap).join(', ')}: optional, not registered.</p>` : '';
    const parts = [
      above.length > 0 ? block(`Used by ${num(above.length)} in ${h(band.name)}`, listOf(above, `users:${band.id}`, family, open)) + DOWN : '',
      own ? `${users.length === 0 ? '<p class="none">No service of this project asks for it. It may be an entry point.</p>' : ''}${card(item, family, model)}` : '',
      below.length > 0 ? DOWN + block(`Needs ${num(below.length)}${own ? ' in ' : ', borrowed from '}${h(band.name)}`, listOf(below, `needs:${band.id}`, family, open)) : '',
      absent,
    ].join('');
    return parts === '' ? '' : lane(bandHead(band, family, model) + parts);
  }).join('');
}

/** A long list is cut by folder, closed, with counts. What is missing is never behind a fold. */
function listOf(items: readonly Item[], key: string, family: Family, open: ReadonlySet<string>, counted = false): string {
  const sorted = [...items].sort((left, right) => Number(right.state === 'missing') - Number(left.state === 'missing') || left.name.localeCompare(right.name));
  const one = (item: Item): string => itemRow(item, counted ? { of: item.users.length, word: 'user' } : undefined);
  if (sorted.length <= FEW || family.small) return grid(sorted.map(one));
  const folders = split(sorted.filter((item) => item.state !== 'missing'), '', FEW).sort((left, right) => right.items.length - left.items.length);
  if (folders.length <= 1 && sorted.length <= 30) return grid(sorted.map(one));
  const alone = folders.filter((folder) => folder.items.length <= 2).flatMap((folder) => folder.items);
  const groups = folders.filter((folder) => folder.items.length > 2).map((folder) => {
    const label = labelOf(folder);
    return fold(`${key}:${label}`, wrap(label), num(folder.items.length), grid(folder.items.map(one)), open);
  });
  return [...sorted.filter((item) => item.state === 'missing').map(one), ...groups, alone.length > 0 ? grid(alone.map(one)) : ''].join('');
}

const MADE: Record<PanelRegistration['kind'], string> = {
  class: 'its class',
  factory: 'a factory',
  value: 'a value',
  alias: 'another registration',
  input: 'createScope()',
};

function madeBy(item: Item, registration: PanelRegistration, model: Model): [string, string] {
  const [target] = itemsOf(model, item.needs);
  if (registration.kind === 'alias' && target !== undefined) return ['Same as', wrap(target.name)];
  return ['Made by', registration.provider === undefined ? MADE[registration.kind] : wrap(registration.provider)];
}

function card(item: Item, family: Family, model: Model): string {
  if (item.state === 'outside') return `<div class="card" tabindex="-1"><h3>${wrap(item.name)}</h3><p>A parent container provides it. That container is not declared in this project.</p></div>`;
  if (item.state === 'missing') {
    const cause = family.causes.find((candidate) => candidate.item === item.id);
    return `<div class="card bad" tabindex="-1"><h3 class="bad">${icon('error')}<span>${wrap(item.name)} is not registered</span></h3>${cause === undefined ? '' : causeBody(cause, model, true)}</div>`;
  }
  const { registration } = item;
  if (registration === undefined) return '';
  const total = (direct: number, all: number): string => `${num(direct)}${all > direct ? ` directly, ${num(all)} in total` : ''}`;
  const facts: Array<[string, string]> = [
    madeBy(item, registration, model),
    ['Lifetime', registration.lifecycle === 'transient' ? 'transient, a new one each time' : registration.kind === 'input' ? 'one per scope' : 'singleton'],
    ['Used by', total(item.users.length, reach(model, item.id, 'users').size)],
    ['Needs', total(item.needs.length, reach(model, item.id, 'needs').size)],
  ];
  if (registration.async) facts.splice(2, 0, ['Ready', 'after initialize()']);
  if (registration.multi) facts.splice(1, 0, ['Token', 'multi, one of several registrations']);
  return `<div class="card" tabindex="-1"><h3>${wrap(item.name)}</h3><dl>${facts.map(([name, value]) => `<dt>${name}</dt><dd>${value}</dd>`).join('')}</dl>${registration.text === undefined ? '' : `<pre>${h(registration.text)}</pre>`}${ownErrors(item, family, model)}<p class="acts">${actions(item, registration, family)}</p></div>`;
}

/** What the analyzer says of this registration, apart from the services it misses: they are listed below. */
function ownErrors(item: Item, family: Family, model: Model): string {
  const place = item.registration?.place;
  if (place === undefined) return '';
  return family.causes.filter((cause) => !isMissing(cause) && cause.diagnostics.some((diagnostic) =>
    diagnostic.place.file === place.file && diagnostic.place.start >= place.start && diagnostic.place.start < place.end))
    .map((cause) => `<div class="note"><h4 class="${cause.severity === 'error' ? 'bad' : ''}">${icon(cause.severity)}<span>${wrap(cause.diagnostics[0]?.message ?? '')}</span></h4>${causeBody(cause, model, true)}</div>`).join('');
}

function actions(item: Item, registration: PanelRegistration, family: Family): string {
  const stopped = family.causes.some((cause) => cause.severity === 'error');
  return [
    registration.place === undefined ? '' : button('Go to registration', 'open', placeValue(registration.place), true),
    registration.providerPlace === undefined ? '' : button('Go to class', 'open', placeValue(registration.providerPlace)),
    stopped ? '' : button('Generated code', 'generated', item.id),
    family.items.length > 1 ? button('Find a path to…', 'from', item.id) : '',
    stopped ? '<span class="quiet">No generated code while the build stops.</span>' : '',
  ].join('');
}

// ---- a folder

function folder(route: Extract<Route, { page: 'folder' }>, { model, open }: Context): string {
  const band = model.bands.get(route.band);
  const family = model.familyOf.get(route.band);
  if (band === undefined || family === undefined) return '';
  const inside = itemsIn(family.items, band.id, route);
  const users = across(model.items, inside, route.path, 'users');
  const needs = across(model.items, inside, route.path, 'needs');
  const sum = (list: typeof users): string => num(list.reduce((total, entry) => total + entry.links, 0));
  const show = (list: typeof users, key: string): string => {
    const one = (entry: (typeof users)[number]): string => {
      const other = entry.band === band.id ? '' : ` <small>${h(model.bands.get(entry.band)?.name ?? '')}</small>`;
      const [first] = entry.items;
      const alone = first !== undefined && first.state !== 'registered';
      return alone ? itemRow(first, { of: entry.links, word: 'link' }) : folderRow(entry.band, entry, wrap(labelOf(entry)) + other, entry.links);
    };
    const rest = list.slice(FOLDERS_SHOWN);
    return grid(list.slice(0, FOLDERS_SHOWN).map(one)) + (rest.length > 0 ? fold(key, plural(rest.length, 'other folder'), '', grid(rest.map(one)), open) : '');
  };
  const links = [
    users.length > 0 ? block(`Asked for ${sum(users)} times from`, show(users, 'users')) + DOWN : '',
    `<div class="card" tabindex="-1"><h3>${wrap(labelOf(route))}</h3><p>${plural(inside.length, 'service')}</p></div>`,
    needs.length > 0 ? DOWN + block(`Asks ${sum(needs)} times for`, show(needs, 'needs')) : '',
  ].join('');
  return lane(bandHead(band, family, model) + links) + lane(insideOf(route, inside));
}

function insideOf(route: Extract<Route, { page: 'folder' }>, items: readonly Item[]): string {
  const parts = !route.own && items.length > SMALL ? split(items, route.path, Infinity) : [];
  if (parts.length <= 1) {
    const sorted = [...items].sort((left, right) => right.users.length - left.users.length || left.name.localeCompare(right.name));
    return block('Inside, by number of users', grid(sorted.map((item) => itemRow(item, { of: item.users.length, word: 'user' }))));
  }
  const label = (part: Folder): string => (part.own ? 'directly in it' : wrap(route.path === '' ? part.path : part.path.slice(route.path.length + 1)));
  return block('Inside, by number of services', grid(parts.sort((left, right) => right.items.length - left.items.length).map((part) => folderRow(route.band, part, label(part), part.items.length))));
}

// ---- a path, and what nobody asks for

function path(from: string, to: string, { model }: Context): string {
  const [start, end] = [model.items.get(from), model.items.get(to)];
  const family = start && model.familyOf.get(start.band);
  if (start === undefined || end === undefined || family === undefined) return '';
  const straight = chain(model, from, to);
  const found = straight ?? chain(model, to, from);
  const title = (text: string, note: string): string => lane(`<div class="blk"><h3 data-first tabindex="-1">${text}</h3><p>${note}</p></div>`);
  if (found === undefined) return title(`${wrap(start.name)} and ${wrap(end.name)} are not linked`, 'Neither one needs the other, directly or through another service.');
  const [top, bottom] = straight === undefined ? [end, start] : [start, end];
  const between = found.ids.length - 2;
  const note = `${straight === undefined ? `The link goes this way, not from ${wrap(start.name)}. ` : ''}${found.ways > 1 ? `One of ${num(found.ways)} chains of this length.` : 'The only chain of this length.'}`;
  const steps = itemsOf(model, found.ids);
  return title(`${wrap(top.name)} needs ${wrap(bottom.name)}${between > 0 ? ` through ${plural(between, 'service')}` : ' directly'}`, note) + family.bands.map((band) => {
    const here = steps.filter((step) => step.band === band.id);
    if (here.length === 0) return '';
    return lane(`${bandHead(band, family, model)}<div class="chain">${here.map((step) => `${step === steps[0] ? '' : DOWN}<button class="step${step.state === 'missing' ? ' bad' : ''}" ${act('service', step.id)}>${iconOf(step)}<span>${wrap(step.name)}</span></button>`).join('')}</div>`);
  }).join('');
}

function unused(id: string, { model, open }: Context): string {
  const family = model.familyOf.get(id);
  if (family === undefined) return '';
  const items = nobodyAsks(family);
  return lane('<div class="blk"><h3 data-first tabindex="-1">Services that no service asks for</h3><p>An entry point is normal here. Anything else may be a registration to remove.</p></div>')
    + family.bands.map((band) => {
      const here = items.filter((item) => item.band === band.id);
      return here.length === 0 ? '' : lane(bandHead(band, family, model) + block(plural(here.length, 'service'), listOf(here, `unused:${band.id}`, family, open)));
    }).join('');
}

// ---- where the reader is

export function crumbsOf(route: Route, model: Model): string {
  const several = model.families.length > 1;
  const here = (text: string): string => `<span aria-current="page">${text}</span>`;
  const crumbs: string[] = [];
  if (several || route.page === 'home') crumbs.push(route.page === 'home' ? here('Containers') : `<button ${act('home', '')}>Containers</button>`);
  if (route.page === 'home') return crumbs.join('');
  const item = route.page === 'service' ? model.items.get(route.item) : route.page === 'path' ? model.items.get(route.from) : undefined;
  const at = route.page === 'folder' ? route.band : route.page === 'map' || route.page === 'unused' ? route.family : (item?.band ?? '');
  const family = model.familyOf.get(at);
  if (family === undefined) return crumbs.join('');
  crumbs.push(route.page === 'map' ? here(h(family.name)) : `<button ${act('map', family.id)}>${h(family.name)}</button>`);
  const folderPath = route.page === 'folder' ? route.path : family.small || item === undefined ? '' : item.dir;
  const band = model.bands.get(at);
  if (band !== undefined && band.id !== family.id && route.page !== 'map' && route.page !== 'unused') {
    crumbs.push(family.small || band.outside ? `<span>${h(band.name)}</span>` : `<button ${act('folder', folderValue(band.id, { path: '', own: false }))}>${h(band.name)}</button>`);
  }
  crumbs.push(...folderCrumbs(at, folderPath, route.page === 'folder'));
  if (route.page === 'service' && item !== undefined) crumbs.push(here(wrap(item.name)));
  if (route.page === 'unused') crumbs.push(here('not asked for'));
  if (route.page === 'path' && item !== undefined) crumbs.push(`<button ${act('service', item.id)}>${wrap(item.name)}</button>`, here('path'));
  return crumbs.join('<b aria-hidden="true">›</b>');
}

/** `ends`: the last folder is the page itself. */
function folderCrumbs(band: string, folderPath: string, ends: boolean): string[] {
  const parts = folderPath.split('/').filter((part) => part !== '');
  if (ends && parts.length === 0) return ['<span aria-current="page">all folders</span>'];
  const cut = parts.length > 3 ? parts.length - 2 : 0;
  const links = parts.slice(cut).map((part, index) => {
    const depth = cut + index + 1;
    if (ends && depth === parts.length) return `<span aria-current="page">${h(part)}</span>`;
    return `<button ${act('folder', folderValue(band, { path: parts.slice(0, depth).join('/'), own: false }))}>${h(part)}</button>`;
  });
  return cut === 0 ? links : [`<span title="${h(parts.slice(0, cut).join('/'))}">…</span>`, ...links];
}
