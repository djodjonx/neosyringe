import type { HostMessage, PageMessage, PanelState, PanelTarget } from '../panel/protocol';
import { drawArcs, paintSelection } from './arcs';
import { plural } from './html';
import { moveFocus } from './keys';
import { itemId, modelOf, type Family, type Item, type Model } from './model';
import { crumbsOf, nameOfRow, pageOf, problemPage, restOf } from './pages';
import { carried, firstRoute, keyOf, type Route } from './route';
import { near, pictureOf, type Picture } from './rows';
import { SearchBox } from './searchBox';
import type { Hit } from './search';

/** A page the reader was on: what comes back with it. */
interface Visit {
  route: Route;
  top: number;
  open: Set<string>;
  focus?: string;
}

declare function acquireVsCodeApi(): { postMessage(message: PageMessage): void };

function part<T extends HTMLElement>(id: string, kind: new () => T): T {
  const found = document.getElementById(id);
  if (!(found instanceof kind)) throw new Error(`the page has no #${id}`);
  return found;
}

class Panel {
  private readonly _body = part('body', HTMLElement);
  private readonly _crumbs = part('crumbs', HTMLElement);
  private readonly _busy = part('busy', HTMLElement);
  private readonly _live = part('live', HTMLElement);
  private readonly _back = part('back', HTMLButtonElement);
  private readonly _forward = part('forward', HTMLButtonElement);
  private readonly _search: SearchBox;
  private _state: PanelState | undefined;
  private _model: Model = modelOf({ projects: [] });
  private _visits: Visit[] = [];
  private _at = -1;
  private _lost: { visits: Visit[]; at: number } | undefined;
  private _drawn: { picture: Picture; family: Family; map: HTMLElement } | undefined;

  constructor(private readonly _post: (message: PageMessage) => void) {
    this._search = new SearchBox(part('query', HTMLInputElement), part('pop', HTMLElement), part('hits', HTMLElement), part('note', HTMLElement), {
      model: () => this._model,
      families: (from) => this._searched(from),
      take: (hit, from) => this._take(hit, from),
      leave: () => this._land(),
      say: (text) => this._say(text),
    });
    document.addEventListener('click', (event) => this._click(event));
    document.addEventListener('keydown', (event) => this._key(event));
    this._body.addEventListener('dblclick', (event) => {
      if (event.target instanceof Element) event.target.closest('.fr')?.querySelector<HTMLElement>('.opn')?.click();
    });
    window.addEventListener('message', (event: MessageEvent<HostMessage>) => this._receive(event.data));
    new ResizeObserver(() => this._draw()).observe(this._body);
    this._post({ command: 'ready' });
  }

  private _receive(message: HostMessage): void {
    if (message.command === 'analysing') this._busy.hidden = false;
    if (message.command === 'select') this._select(message.target);
    if (message.command === 'state') this._show(message.state, message.target);
  }

  // ---- a new analysis keeps the page, its scroll, its open lists and its focus

  private _show(state: PanelState, target: PanelTarget | undefined): void {
    const focused = this._body.contains(document.activeElement);
    this._keep();
    this._busy.hidden = true;
    this._state = state;
    if (state.problem !== undefined) {
      this._render();
      this._restore(focused);
      return;
    }
    this._model = modelOf(state);
    this._carry();
    this._render();
    this._restore(focused);
    if (target !== undefined) this._select(target);
  }

  /**
   * The visits whose page still exists stay. When the current one is gone (a save with a syntax error is enough), all of
   * them are kept aside: they come back with it, unless the reader went somewhere else.
   */
  private _carry(): void {
    const { visits, at } = this._lost ?? { visits: this._visits, at: this._at };
    const current = visits[at];
    const keep = (visit: Visit): Visit[] => {
      const route = carried(visit.route, this._model);
      return route === undefined ? [] : [{ ...visit, route }];
    };
    const upTo = visits.slice(0, at + 1).flatMap(keep);
    const alive = current === undefined ? undefined : carried(current.route, this._model);
    if (alive !== undefined) {
      this._lost = undefined;
      this._visits = [...upTo, ...visits.slice(at + 1).flatMap(keep)];
      // By rank, not by page: the reader may have come here twice.
      this._at = upTo.length - 1;
      return;
    }
    if (current !== undefined) this._lost = { visits, at };
    this._visits = [{ route: firstRoute(this._model), top: 0, open: new Set() }];
    this._at = 0;
  }

  private _select(target: PanelTarget): void {
    if (target.registration !== undefined) this._go({ page: 'service', item: itemId(target.container, target.registration) });
    else {
      const family = this._model.familyOf.get(target.container);
      if (family === undefined) return;
      this._go({ page: 'map', family: family.id });
      // An error above the picture is what the reader came for.
      if (family.bands.length < 2 || family.causes.some((cause) => cause.severity === 'error')) return;
      const band = [...this._body.querySelectorAll<HTMLElement>('[data-band]')].find((candidate) => candidate.dataset.band === target.container);
      band?.scrollIntoView({ block: 'start' });
    }
  }

  private _keep(): void {
    const visit = this._visits[this._at];
    if (visit === undefined) return;
    visit.top = this._body.scrollTop;
    visit.open = new Set([...this._body.querySelectorAll<HTMLElement>('details[open]')].map((list) => list.dataset.fold ?? ''));
    const { activeElement } = document;
    if (activeElement instanceof HTMLElement && activeElement.dataset.key !== undefined) visit.focus = activeElement.dataset.key;
  }

  private _go(route: Route): void {
    const current = this._visits[this._at];
    if (current !== undefined && keyOf(current.route) === keyOf(route)) return;
    if (carried(route, this._model) === undefined) return;
    this._keep();
    this._lost = undefined;
    this._visits = [...this._visits.slice(0, this._at + 1), { route, top: 0, open: new Set() }];
    this._at += 1;
    this._render();
    this._body.scrollTop = 0;
    this._land();
  }

  private _move(step: -1 | 1): void {
    if (this._visits[this._at + step] === undefined) return;
    this._keep();
    this._at += step;
    this._render();
    this._restore(true);
  }

  private _restore(focus: boolean): void {
    const visit = this._visits[this._at];
    this._body.scrollTop = visit?.top ?? 0;
    if (!focus) return;
    const control = [...this._body.querySelectorAll<HTMLElement>('[data-key]')].find((candidate) => candidate.dataset.key === visit?.focus);
    (control ?? this._first()).focus({ preventScroll: true });
  }

  /** The focus goes to what the page is about, and a screen reader reads it. */
  private _land(): void {
    const first = this._first();
    first.focus({ preventScroll: true });
    // A service has its users above it; every other page reads from its top.
    if (first.matches('.card')) first.scrollIntoView({ block: 'nearest' });
  }

  private _first(): HTMLElement {
    return this._body.querySelector<HTMLElement>('.card, [data-first], .pick') ?? this._body;
  }

  private _render(): void {
    const visit = this._visits[this._at];
    if (visit === undefined || this._state === undefined) return;
    this._drawn = undefined;
    this._back.disabled = this._at === 0;
    this._forward.disabled = this._at === this._visits.length - 1;
    this._say('');
    if (this._state.problem !== undefined) {
      this._crumbs.innerHTML = '';
      this._body.innerHTML = problemPage(this._state);
      return;
    }
    this._crumbs.innerHTML = crumbsOf(visit.route, this._model);
    this._body.innerHTML = pageOf(visit.route, { model: this._model, failures: this._state.failures, open: visit.open });
    const map = this._body.querySelector<HTMLElement>('[data-map]');
    const family = map === null ? undefined : this._model.familyOf.get(map.dataset.map ?? '');
    if (map === null || family === undefined) return;
    this._drawn = { picture: pictureOf(family), family, map };
    this._draw();
  }

  private _draw(): void {
    if (this._drawn === undefined) return;
    drawArcs(this._drawn.map, this._drawn.picture, this._drawn.family.small);
    this._paint();
  }

  private _paint(): void {
    const route = this._visits[this._at]?.route;
    if (this._drawn === undefined || route?.page !== 'map') return;
    const { picture, family, map } = this._drawn;
    const rows = new Map(picture.rows.map((row) => [row.id, row]));
    const chosen = route.pick !== undefined && rows.has(route.pick) ? route.pick : undefined;
    paintSelection(map, picture, family.small, chosen, (id) => {
      const row = rows.get(id);
      return row === undefined ? '' : restOf(row, this._model);
    });
  }

  private _pick(id: string): void {
    const route = this._visits[this._at]?.route;
    if (route?.page !== 'map' || this._drawn === undefined) return;
    route.pick = route.pick === id ? undefined : id;
    this._paint();
    const row = this._drawn.picture.rows.find((candidate) => candidate.id === route.pick);
    if (row === undefined) {
      this._say('');
      return;
    }
    const around = [...near(this._drawn.picture.links, row.id).values()];
    const word = this._drawn.family.small ? 'service' : 'folder';
    this._say(`${nameOfRow(row)}: used by ${plural(around.filter((link) => link.asks > 0).length, word)}, needs ${plural(around.filter((link) => link.gives > 0).length, word)}`);
  }

  // ---- what the reader does

  private _searched(from: Item | undefined): readonly Family[] {
    const family = from === undefined ? undefined : this._model.familyOf.get(from.band);
    return family === undefined ? this._model.families : [family];
  }

  private _take(hit: Hit, from: Item | undefined): void {
    if (hit.kind === 'folder') this._go({ page: 'folder', band: hit.band, path: hit.path, own: false });
    else if (from !== undefined) this._go({ page: 'path', from: from.id, to: hit.item.id });
    else this._go({ page: 'service', item: hit.item.id });
  }

  private _click(event: MouseEvent): void {
    const control = event.target instanceof Element ? event.target.closest<HTMLElement>('button') : null;
    if (control === null) return;
    if (control === this._back) this._move(-1);
    else if (control === this._forward) this._move(1);
    else this._act(control.dataset.act ?? '', control.dataset.value ?? '');
  }

  private _act(name: string, value: string): void {
    switch (name) {
      case 'pick': return this._pick(value);
      case 'home': return this._go({ page: 'home' });
      case 'map': return this._go({ page: 'map', family: value });
      case 'unused': return this._go({ page: 'unused', family: value });
      case 'service': return this._go({ page: 'service', item: value });
      case 'refresh': return this._post({ command: 'refresh' });
      case 'folder': {
        const [band, path, own] = JSON.parse(value) as [string, string, boolean];
        return this._go({ page: 'folder', band, path, own });
      }
      case 'from': {
        this._search.reset(this._model.items.get(value));
        return this._search.focus();
      }
      case 'open': {
        const [path, start, end] = JSON.parse(value) as [string, number, number];
        return this._post({ command: 'openFile', path, start, end });
      }
      case 'generated': {
        const band = this._model.items.get(value)?.band;
        if (band !== undefined) this._post({ command: 'generated', container: band, registration: value.slice(band.length + 1) });
      }
    }
  }

  private _key(event: KeyboardEvent): void {
    if (event.metaKey || event.ctrlKey) return;
    const typing = event.target instanceof HTMLInputElement;
    if (event.altKey) {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      this._move(event.key === 'ArrowLeft' ? -1 : 1);
    } else if (!typing && event.key === '/') {
      event.preventDefault();
      this._search.focus();
    } else if (!typing && moveFocus(this._body, event.key)) event.preventDefault();
  }

  private _say(text: string): void {
    this._live.textContent = text;
  }
}

const host = acquireVsCodeApi();
new Panel((message) => host.postMessage(message));
