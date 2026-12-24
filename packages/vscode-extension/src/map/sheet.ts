import type { PanelRegistration, PanelState } from '../panel/protocol';
import { baseName, causeBlock, placeOf, placeValue } from './errors';
import { act, button, fold, h, icon, kindOf, noteOf, num, plural, wrap } from './html';
import { chain, errorsOf, nobodyAsks, type Cause, type Family, type Item, type Model } from './model';
import type { Route } from './route';

/** The details beside the map: the selected service, a path, an error, or the containers themselves. */

/** The neighbours listed before the reader asks for the others. */
const LISTED = 60;

const itemsOf = (model: Model, ids: readonly string[]): Item[] => ids.flatMap((id) => model.items.get(id) ?? []);

export function sheetOf(route: Route, family: Family, model: Model, open: ReadonlySet<string>): string {
  if (route.page === 'path') return pathSheet(route.from, route.to, model);
  if (route.page === 'cause') {
    const cause = family.causes.find(({ id }) => id === route.cause);
    if (cause !== undefined) return `${title(icon(cause.severity), cause.severity === 'error' ? 'The build stops' : 'A warning', placeOf(cause), '')}${causeBlock(cause)}`;
  }
  const item = route.page === 'service' ? model.items.get(route.item) : undefined;
  return item === undefined ? overview(family, route.page === 'unused') : serviceSheet(item, family, model, open);
}

const title = (mark: string, name: string, actions: string, facts: string): string =>
  `<div class="top"><h2 tabindex="-1" data-first>${mark}<span>${name}</span></h2>${facts === '' ? '' : `<p class="facts">${facts}</p>`}${actions === '' ? '' : `<p class="acts">${actions}</p>`}</div>`;

/** A service in a list: a click goes to it. */
function row(item: Item, model: Model, from: string, end = ''): string {
  const home = model.bands.get(item.band);
  const where = item.band === from || item.state !== 'registered' ? noteOf(item) : `${isAbove(from, item.band, model) ? 'borrowed from' : 'in'} ${home?.name ?? ''}`;
  return `<button class="row${item.state === 'missing' ? ' lost' : ''}" ${act('service', item.id)}>${icon(kindOf(item))}<span class="nm">${h(item.name)}</span><small>${h(end === '' ? where : end)}</small></button>`;
}

function isAbove(child: string, parent: string, model: Model): boolean {
  const seen = new Set<string>();
  for (let band = model.bands.get(child)?.parent; band !== undefined && !seen.has(band); band = model.bands.get(band)?.parent) {
    if (band === parent) return true;
    seen.add(band);
  }
  return false;
}

const none = (words: string): string => `<p class="none">${words}</p>`;

function listOf(ids: readonly string[], model: Model, from: string, key: string, open: ReadonlySet<string>): string {
  const rows = itemsOf(model, ids).map((item) => row(item, model, from));
  const rest = rows.slice(LISTED);
  return rows.slice(0, LISTED).join('') + (rest.length === 0 ? '' : fold(key, `${num(rest.length)} more`, rest.join(''), open));
}

// ---- a service

function serviceSheet(item: Item, family: Family, model: Model, open: ReadonlySet<string>): string {
  const causes = causesOf(item, family);
  const unknown = item.state === 'missing' ? 'Unknown until it is registered.' : item.state === 'outside' ? 'Unknown: this project does not declare it.' : 'Nothing.';
  const absent = item.absent.length === 0 ? '' : none(`${item.absent.map(wrap).join(', ')}: optional, not registered.`);
  return [
    title(icon(kindOf(item)), wrap(item.name), actionsOf(item, family, causes), factsOf(item, model)),
    overrides(item, model),
    causes.map(causeBlock).join(''),
    '<div class="links">',
    `<section><h3>Used by ${item.users.length === 0 ? '' : num(item.users.length)}</h3>${item.users.length === 0 ? none('No service. Your code can resolve it.') : listOf(item.users, model, item.band, 'users', open)}</section>`,
    `<section><h3>Needs ${item.needs.length === 0 ? '' : num(item.needs.length)}</h3>${item.needs.length > 0 ? listOf(item.needs, model, item.band, 'needs', open) : absent === '' ? none(unknown) : ''}${absent}</section>`,
    '</div>',
    item.registrations.map(([id, registration]) => written(id, registration, item, family)).join(''),
  ].join('');
}

/** The service is missing, it needs one that is, or its own registration is refused. */
function causesOf(item: Item, family: Family): Cause[] {
  return family.causes.filter((cause) => cause.item === item.id || (cause.item !== undefined && item.needs.includes(cause.item))
    || (cause.item === undefined && cause.diagnostics.some(({ place }) => item.registrations.some(([, registration]) =>
      registration.place?.file === place.file && place.start >= registration.place.start && place.start < registration.place.end))));
}

function factsOf(item: Item, model: Model): string {
  const band = model.bands.get(item.band);
  const home = h(band?.name ?? '');
  if (item.state === 'outside') return 'A parent container provides it. This project does not declare that container.';
  if (item.state === 'missing') return `No registration in ${home}${band?.parent === undefined ? '' : ' nor its parents'}`;
  const { registration, registrations } = item;
  if (registration === undefined) return '';
  if (registration.kind === 'value' || registration.kind === 'input') return `${registration.kind === 'value' ? 'Value, supplied to' : 'Scope input, supplied to'} ${home}`;
  const [target] = itemsOf(model, item.needs);
  const made = registrations.length > 1 ? `${registrations.length} registrations`
    : registration.kind === 'alias' ? `Same as ${wrap(target?.name ?? 'another service')}`
      : registration.kind === 'factory' ? (registration.async ? 'Async factory' : 'Factory') : 'Class';
  return `${made}, ${registration.lifecycle} in ${home}${registrations.length === 1 && registration.provider !== undefined ? `, built by ${wrap(registration.provider)}` : ''}`;
}

/** The parent registers the same token: which of the two a service gets depends on where it is. */
function overrides(item: Item, model: Model): string {
  const token = item.registration?.token;
  if (token === undefined) return '';
  const seen = new Set<string>();
  for (let band = model.bands.get(item.band)?.parent; band !== undefined && !seen.has(band); band = model.bands.get(band)?.parent) {
    seen.add(band);
    const other = model.items.get(`${band}\n${token}`);
    if (other === undefined) continue;
    const home = h(model.bands.get(band)?.name ?? '');
    const [first, ...others] = itemsOf(model, other.users);
    const keep = first === undefined ? '' : others.length === 0 ? ` ${wrap(first.name)} keeps the one from ${home}.` : ` ${plural(others.length + 1, 'service')} keep the one from ${home}.`;
    return `<p class="facts">Overrides ${wrap(item.name)} from ${home}.${keep}</p>`;
  }
  return '';
}

function actionsOf(item: Item, family: Family, causes: readonly Cause[]): string {
  const { registration, registrations } = item;
  const path = family.items.length > 1 ? button(`${icon('path')}Path to…`, 'from', item.id) : '';
  if (registration === undefined) return causes[0] === undefined ? path : placeOf(causes[0]) + path;
  // Several registrations: each has its own under its text.
  if (registrations.length > 1) return path;
  return placesOf(registration) + generated(item.id, family) + path;
}

function placesOf(registration: PanelRegistration): string {
  const { place, line, providerPlace } = registration;
  return (place === undefined ? '' : button(`${icon('goto')}${h(baseName(place.file))}${line === undefined ? '' : `:${line}`}`, 'open', placeValue(place)))
    // Its own file names it. In the file of the container, that name would be on two buttons.
    + (providerPlace === undefined ? '' : button(`${icon('class')}${wrap(providerPlace.file === place?.file ? (registration.provider ?? registration.name) : baseName(providerPlace.file))}`, 'open', placeValue(providerPlace)));
}

const generated = (id: string, family: Family): string =>
  (errorsOf(family).length > 0 ? '<span class="quiet">No generated code while the build stops</span>' : button(`${icon('code')}Generated code`, 'generated', id));

/** The registration as it is written, with the lines of its file. */
function written(id: string, registration: PanelRegistration, item: Item, family: Family): string {
  const several = item.registrations.length > 1;
  const head = several ? `<h3>${wrap(registration.provider ?? registration.name)}</h3><p class="acts">${placesOf(registration)}${generated(`${item.band}\n${id}`, family)}</p>` : '';
  if (registration.text === undefined) return head;
  const lines = registration.text.split('\n');
  const indents = lines.slice(1).filter((line) => line.trim() !== '').map((line) => line.length - line.trimStart().length);
  const cut = indents.length === 0 ? 0 : Math.min(...indents);
  const first = registration.line ?? 1;
  return `${head}<pre>${lines.map((line, index) => `<span class="cl"><i>${first + index}</i>${h(index === 0 ? line : line.slice(cut)) || ' '}</span>`).join('')}</pre>`;
}

// ---- nothing is selected

function overview(family: Family, unused: boolean): string {
  const services = family.items.filter((item) => item.state === 'registered');
  const names = family.bands.filter((band) => !band.outside).map((band) => h(band.name)).join(', ');
  const alone = nobodyAsks(family);
  if (unused) return `${title(icon('container'), 'Services that no service asks for', button('Show all the services', 'map', family.id), 'An entry point is normal here. Anything else may be a registration to remove.')}`;
  const top = [...services].sort((left, right) => right.users.length - left.users.length).slice(0, 10).filter((item) => item.users.length > 0);
  return `${title(icon('container'), names, '', `${plural(services.length, 'service')}. Select one to see its links.`)}${top.length === 0 ? '' : `<h3>Most used</h3>${top.map((item) => rowOfTop(item)).join('')}`}${alone.length === 0 ? '' : `<p class="acts">${button(`${plural(alone.length, 'service')} that no service asks for`, 'unused', family.id)}</p>`}`;
}

const rowOfTop = (item: Item): string =>
  `<button class="row" ${act('service', item.id)}>${icon(kindOf(item))}<span class="nm">${h(item.name)}</span><small>${plural(item.users.length, 'user')}</small></button>`;

// ---- a path between two services

function pathSheet(from: string, to: string, model: Model): string {
  const [start, end] = [model.items.get(from), model.items.get(to)];
  if (start === undefined || end === undefined) return '';
  const back = button(`Back to ${h(start.name)}`, 'service', start.id);
  const straight = chain(model, from, to);
  const link = straight ?? chain(model, to, from);
  if (link === undefined) return title(icon('path'), `${wrap(start.name)} and ${wrap(end.name)} are not linked`, back, 'Neither one needs the other, directly or through another service.');
  const [top, bottom] = straight === undefined ? [end, start] : [start, end];
  const between = link.ids.length - 2;
  const note = `${straight === undefined ? `The link goes this way, not from ${wrap(start.name)}. ` : ''}${link.ways > 1 ? `One of ${num(link.ways)} chains of this length.` : 'The only chain of this length.'}`;
  return title(icon('path'), `${wrap(top.name)} needs ${wrap(bottom.name)}${between > 0 ? ` through ${plural(between, 'service')}` : ' directly'}`, back, note)
    + itemsOf(model, link.ids).map((item) => row(item, model, top.band)).join('');
}

// ---- pages with no map

/** Containers that share nothing: a list, each one opens its own map. `failed`: a project could not be read. */
export function homePage({ families }: Model, failed: boolean): string {
  if (families.length === 0) return failed ? UNREAD : NOTHING;
  const projects = [...new Set(families.map(({ project }) => project))];
  const total = families.reduce((sum, family) => sum + family.bands.filter((band) => !band.outside).length, 0);
  return `<div class="page"><h2 tabindex="-1" data-first>${plural(total, 'container')}</h2>${projects.map((project) =>
    `${projects.length > 1 ? `<h3>${wrap(project)}</h3>` : ''}${families.filter((family) => family.project === project).map(familyRow).join('')}`).join('')}</div>`;
}

function familyRow(family: Family): string {
  const errors = errorsOf(family).length;
  const root = family.bands.find(({ id }) => id === family.id);
  const children = family.bands.filter((band) => !band.outside && band.id !== family.id).map(({ name }) => name);
  const notes = [root?.title ?? '', children.length === 0 ? '' : `with ${children.slice(0, 3).join(', ')}${children.length > 3 ? ` and ${children.length - 3} more` : ''}`, errors === 0 ? '' : plural(errors, 'error')].filter((note) => note !== '');
  return `<button class="row${errors > 0 ? ' lost' : ''}" ${act('map', family.id)}>${icon(errors > 0 ? 'error' : 'container')}<span class="nm">${h(family.name)}</span><small>${h([...notes, plural(family.items.filter((item) => item.state === 'registered').length, 'service')].join(', '))}</small></button>`;
}

const NOTHING = `<div class="page"><h2 tabindex="-1" data-first>No container in this workspace</h2><p>NeoSyringe looks for calls to <code>defineBuilderConfig</code>. Add one and save the file: it appears here.</p><pre>import { defineBuilderConfig } from '@djodjonx/neosyringe';

export const app = defineBuilderConfig({
  name: 'App',
  injections: [{ token: UserService }],
});</pre><p class="acts">${button('Analyse again', 'refresh', '', true)}<a class="lnk" href="https://djodjonx.github.io/neosyringe/guide/quick-start">Quick start</a></p></div>`;

const UNREAD = `<div class="page"><h2 tabindex="-1" data-first>No container to show</h2><p>The analysis could not read the project. Its error is above.</p><p class="acts">${button('Analyse again', 'refresh', '', true)}</p></div>`;

/** The services a text finds when no map is on the screen, with the container of each. */
export function hitsPage(items: readonly Item[], model: Model): string {
  const rows = items.slice(0, LISTED).map((item) => row(item, model, ''));
  return `<div class="page"><h2>${plural(items.length, 'service')}</h2>${rows.join('')}${items.length > LISTED ? `<p class="none">${num(items.length - LISTED)} more. Type more letters.</p>` : ''}</div>`;
}

export const problemPage = (state: PanelState): string =>
  `<div class="page"><h2 class="lost" tabindex="-1" data-first>${icon('error')}<span>The analysis stopped</span></h2><pre>${h(state.problem ?? '')}</pre><p class="acts">${button('Analyse again', 'refresh', '', true)}</p></div>`;
