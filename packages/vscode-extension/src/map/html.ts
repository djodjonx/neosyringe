import type { Item } from './model';

/** The pieces of the page. Every text that comes from the project goes through `h` or `wrap`. */

export const h = (text: string): string => text.replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char] ?? char);

/** A name that may break between its words, and a path after its slashes. */
export const wrap = (text: string): string => h(text).replace(/([a-z0-9])([A-Z])/g, '$1<wbr>$2').replace(/([/.])/g, '$1<wbr>');

export const num = (count: number): string => count.toLocaleString('en');

export const plural = (count: number, word: string): string => `${num(count)} ${word}${count === 1 ? '' : 's'}`;

export type IconName = 'class' | 'multi' | 'factory' | 'value' | 'alias' | 'input' | 'outside' | 'error' | 'warning' | 'container' | 'open' | 'shut' | 'goto' | 'code' | 'path';

export const icon = (name: IconName): string => `<i class="ci ci-${name}" aria-hidden="true"></i>`;

/** How a service is made, as the icons of the page and of the tree show it. */
export function kindOf(item: Pick<Item, 'state' | 'registration' | 'registrations'>): IconName {
  if (item.state === 'missing') return 'error';
  if (item.state === 'outside') return 'outside';
  return item.registrations.length > 1 ? 'multi' : (item.registration?.kind ?? 'class');
}

/** The few words beside the name of a service. */
export function noteOf(item: Item): string {
  if (item.state === 'missing') return 'not registered';
  if (item.state === 'outside') return 'from a parent';
  const { registration, registrations } = item;
  if (registration === undefined) return '';
  if (registrations.length > 1) return registrations.map(([, { provider, name }]) => provider ?? name).join(', ');
  if (registration.kind === 'factory') return registration.async ? 'async factory' : 'factory';
  if (registration.kind === 'input') return 'scope input';
  return registration.kind === 'class' ? (registration.provider ?? '') : registration.kind;
}

/** The attributes of a control: `data-key` is what the focus comes back to. */
export function act(name: string, value: string, key = `${name}:${value}`): string {
  return `data-act="${name}" data-value="${h(value)}" data-key="${h(key)}"`;
}

export const button = (label: string, name: string, value: string, primary = false): string =>
  `<button class="${primary ? 'btn' : 'lnk'}" ${act(name, value)}>${label}</button>`;

/** A list the reader opens. `open` is what the reader left open. */
export function fold(key: string, title: string, body: string, open: ReadonlySet<string>): string {
  return `<details data-fold="${h(key)}"${open.has(key) ? ' open' : ''}><summary data-key="${h(`fold:${key}`)}">${title}</summary>${body}</details>`;
}
