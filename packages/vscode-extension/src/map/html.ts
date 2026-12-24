import type { Item } from './model';

/** The pieces of the page. Every text that comes from the project goes through `h` or `wrap`. */

export const h = (text: string): string => text.replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char] ?? char);

/** A name that may break between its words, and a path after its slashes. */
export const wrap = (text: string): string => h(text).replace(/([a-z0-9])([A-Z])/g, '$1<wbr>$2').replace(/([/.])/g, '$1<wbr>');

export const num = (count: number): string => count.toLocaleString('en');

export const plural = (count: number, word: string): string => `${num(count)} ${word}${count === 1 ? '' : 's'}`;

export type IconName =
  | 'folder' | 'class' | 'interface' | 'property' | 'error' | 'warning' | 'down' | 'container';

export const icon = (name: IconName): string => `<i class="ci ci-${name}" aria-hidden="true"></i>`;

export function iconOf(item: Item): string {
  if (item.state === 'missing') return icon('error');
  return icon(item.registration?.tokenKind ?? 'class');
}

/** The attributes of a control: `data-key` is what the focus comes back to. */
export function act(name: string, value: string, key = `${name}:${value}`): string {
  return `data-act="${name}" data-value="${h(value)}" data-key="${h(key)}"`;
}

export const button = (label: string, name: string, value: string, primary = false): string =>
  `<button class="${primary ? 'btn' : 'lnk'}" ${act(name, value)}>${label}</button>`;

export const grid = (cells: readonly string[]): string => `<div class="grid">${cells.join('')}</div>`;

/** A list the reader opens. `open` is what the reader left open on this page. */
export function fold(key: string, title: string, count: string, body: string, open: ReadonlySet<string>): string {
  return `<details data-fold="${h(key)}"${open.has(key) ? ' open' : ''}><summary data-key="${h(`fold:${key}`)}"><span>${title}</span>${count === '' ? '' : `<em>${count}</em>`}</summary>${body}</details>`;
}

export const block = (title: string, body: string): string => `<div class="blk"><h3>${title}</h3>${body}</div>`;

export const lane = (body: string): string => `<section class="lane">${body}</section>`;

export const DOWN = '<i class="ci ci-down dn" aria-hidden="true"></i>';
