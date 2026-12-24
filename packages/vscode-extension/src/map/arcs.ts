import { near, widthOf, type Link, type Picture } from './rows';

/** The room beside the rows: dependencies on the right, links that go back up on the left. The style sheet has the same. */
const RIGHT = 64;
const LEFT = 28;

/** The curve from the middle `from` to the middle `to` of two rows, on the edge `x`. `side` is 1 on the right, -1 on the left. */
export function curveOf(from: number, to: number, x: number, side: 1 | -1): string {
  const room = side === 1 ? RIGHT : LEFT;
  const reach = side * Math.min(room, 14 + Math.abs(to - from) * 0.16) * 1.33;
  const [start, end] = from < to ? [from + 4, to - 4] : [from - 4, to + 4];
  const round = (value: number): number => Math.round(value * 10) / 10;
  return `M${round(x)} ${round(start)}C${round(x + reach)} ${round(start)} ${round(x + reach)} ${round(end)} ${round(x + side * 3)} ${round(end)}`;
}

const MARKER = '<defs><marker id="tip" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto"><path class="tip" d="M0 .5 7.5 4 0 7.5z"/></marker></defs>';

/** Draws the arcs from where the rows are, so the size of the font and of the panel are the ones of the reader. */
export function drawArcs(map: HTMLElement, picture: Picture, small: boolean): void {
  const rows = new Map([...map.querySelectorAll<HTMLElement>('[data-row]')].map((row) => [row.dataset.row ?? '', row]));
  const order = new Map([...rows.keys()].map((id, index) => [id, index]));
  const isUp = (link: Link): boolean => (order.get(link.from) ?? 0) > (order.get(link.to) ?? 0);
  map.classList.toggle('up', picture.links.some(isUp));
  const svg = map.querySelector('svg');
  if (svg === null) return;
  const top = map.getBoundingClientRect();
  const boxes = new Map([...rows].map(([id, row]) => [id, row.getBoundingClientRect()]));
  const paths = picture.links.flatMap((link, index) => {
    const [from, to] = [boxes.get(link.from), boxes.get(link.to)];
    if (from === undefined || to === undefined) return [];
    const middle = (box: DOMRect): number => box.top - top.top + box.height / 2;
    const up = isUp(link);
    const curve = curveOf(middle(from), middle(to), up ? from.left - top.left : from.right - top.left, up ? -1 : 1);
    return [`<path data-link="${index}"${index >= picture.drawn ? ' class="hid"' : ''} stroke-width="${widthOf(link, picture.links, small).toFixed(1)}" d="${curve}" marker-end="url(#tip)"/>`];
  });
  svg.setAttribute('width', String(top.width));
  svg.setAttribute('height', String(top.height));
  svg.innerHTML = MARKER + paths.join('');
}

/** Shows the links of the row `id`, or the usual picture when there is none. `rest` is the text of a row nothing selects. */
export function paintSelection(map: HTMLElement, picture: Picture, small: boolean, id: string | undefined, rest: (row: string) => string): void {
  const around = id === undefined ? new Map<string, { asks: number; gives: number }>() : near(picture.links, id);
  map.classList.toggle('sel', id !== undefined);
  for (const path of map.querySelectorAll<SVGPathElement>('path[data-link]')) {
    const link = picture.links[Number(path.dataset.link)];
    path.classList.toggle('on', id !== undefined && link !== undefined && (link.from === id || link.to === id));
  }
  for (const row of map.querySelectorAll<HTMLElement>('[data-row]')) {
    const key = row.dataset.row ?? '';
    const link = around.get(key);
    const chosen = key === id;
    row.classList.toggle('me', chosen);
    row.classList.toggle('rel', link !== undefined);
    const [pick, open] = row.querySelectorAll('button');
    pick?.setAttribute('aria-pressed', String(chosen));
    if (open !== undefined) open.hidden = !chosen;
    const end = row.querySelector('em');
    if (end !== null) end.textContent = link === undefined ? rest(key) : relationOf(link, small);
  }
}

function relationOf(link: { asks: number; gives: number }, small: boolean): string {
  const asks = link.asks === 0 ? '' : small ? 'uses it' : `asks ${link.asks.toLocaleString('en')}`;
  const gives = link.gives === 0 ? '' : small ? 'needed' : `gives ${link.gives.toLocaleString('en')}`;
  return [asks, gives].filter((part) => part !== '').join(', ');
}
