import { act, h, icon, kindOf, noteOf, plural } from './html';
import type { Band, Family, Item, Model } from './model';
import { commonEnd } from './sections';

/** What the reader looks at, and how the boxes around it show it. */
export interface Look {
  selected?: string;
  /** The direct links of the selected service. */
  near: ReadonlySet<string>;
  /** Out of what the reader looks at: still readable, not in the way. */
  dim: (id: string) => boolean;
  /** The services an error stops. */
  stopped: ReadonlySet<string>;
}

/** A service as a box. `end`: the last word its neighbours share, written in a lighter colour. */
export function box(item: Item, look: Look, end = ''): string {
  const { name } = item;
  const state = [
    item.id === look.selected ? 'me' : look.near.has(item.id) ? 'rel' : look.dim(item.id) ? 'dim' : '',
    item.state === 'missing' ? 'lost' : '',
    item.registrations.length > 1 ? 'multi' : '',
    look.stopped.has(item.id) ? 'stopped' : '',
  ].filter((part) => part !== '').join(' ');
  const label = [name, noteOf(item), look.stopped.has(item.id) ? 'has an error' : '', `used by ${plural(item.users.length, 'service')}`, `needs ${plural(item.needs.length, 'service')}`].filter((part) => part !== '').join(', ');
  const shown = end !== '' && name.endsWith(end) && name.length > end.length ? `${h(name.slice(0, -end.length))}<small>${h(end)}</small>` : h(name);
  const count = item.registrations.length > 1 ? `<em>${item.registrations.length}</em>` : '';
  return `<button class="box${state === '' ? '' : ` ${state}`}" data-box="${h(item.id)}" tabindex="-1" ${act('service', item.id, `box:${item.id}`)} aria-pressed="${item.id === look.selected}" aria-label="${h(label)}" title="${h(item.dir === '' ? name : `${name}\n${item.dir}`)}">${icon(kindOf(item))}<span class="nm">${shown}</span>${count}</button>`;
}

/** Boxes in columns of one width. The page sets the width from `data-names`: the policy allows no style in the markup. */
export function rack(items: readonly Item[], look: Look): string {
  const names = items.map(({ name }) => name);
  const end = commonEnd(names);
  const sizes = names.map((name) => name.length).sort((left, right) => left - right);
  return `<div class="rack" data-chars="${sizes[Math.floor((sizes.length - 1) * 0.85)] ?? 0}">${items.map((item) => box(item, look, end)).join('')}</div>`;
}

/** The title of a container: its variable, its own name, its parent. */
export function headOf(band: Band, model: Model): string {
  const parent = band.parent === undefined ? undefined : model.bands.get(band.parent);
  const notes = [band.title ?? '', parent === undefined || parent.outside ? '' : `child of ${parent.name}`].filter((note) => note !== '');
  return `<b>${h(band.name)}</b>${notes.length === 0 ? '' : ` <span>${h(notes.join(', '))}</span>`}`;
}

export const countOf = (family: Family, band: Band): string =>
  plural(family.items.filter((item) => item.band === band.id && item.state !== 'missing').length, 'service');
