import type { HostMessage, PageMessage, PanelState, PanelTarget } from '../panel/protocol';
import { alertsOf } from './errors';
import { h, plural } from './html';
import { moveFocus } from './keys';
import type { Sizes } from './layout';
import { itemId, modelOf, type Family, type Item, type Model } from './model';
import { carried, familyAt, firstRoute, keyOf, routeOf, type Route } from './route';
import { queryOf, search } from './search';
import { hitsPage, homePage, problemPage, sheetOf } from './sheet';
import { drawTrunk } from './trunk';
import { drawFrames, drawGrid, drawPicture, lookOf, viewOf } from './views';

/** A page the reader was on: what comes back with it. */
interface Visit {
  route: Route;
  /** Only the services linked to the selected one. */
  related: boolean;
  /** Not there before the reader left the page once. */
  top?: number;
  sheetTop: number;
  /** The lists left open. */
  open: Set<string>;
  focus?: string;
}

declare function acquireVsCodeApi(): { postMessage(message: PageMessage): void };

function part<T extends HTMLElement>(id: string, kind: new () => T): T {
  const found = document.getElementById(id);
  if (!(found instanceof kind)) throw new Error(`the page has no #${id}`);
  return found;
}

/** The control a key names. A key holds the id of a token: it is not a selector. */
const withKey = (area: HTMLElement, key: string | undefined): HTMLElement | undefined =>
  key === undefined ? undefined : [...area.querySelectorAll<HTMLElement>('[data-key]')].find((control) => control.dataset.key === key);

class Panel {
  private readonly _body = part('body', HTMLElement);
  private readonly _map = part('map', HTMLElement);
  private readonly _sheet = part('sheet', HTMLElement);
  private readonly _alerts = part('alerts', HTMLElement);
  private readonly _crumbs = part('crumbs', HTMLElement);
  private readonly _busy = part('busy', HTMLElement);
  private readonly _live = part('live', HTMLElement);
  private readonly _back = part('back', HTMLButtonElement);
  private readonly _forward = part('forward', HTMLButtonElement);
  private readonly _query = part('query', HTMLInputElement);
  private readonly _related = part('related', HTMLInputElement);
  private readonly _pen = document.createElement('canvas').getContext('2d');
  private _state: PanelState | undefined;
  private _model: Model = modelOf({ projects: [] });
  private _visits: Visit[] = [];
  private _at = -1;
  private _lost: { visits: Visit[]; at: number } | undefined;
  /** The start of the path whose end the reader chooses. */
  private _from: string | undefined;
  /** The folders the reader opened or closed, whatever the page. */
  private readonly _sections = new Map<string, boolean>();
  /** What the map shows: the same text for two drawings that keep their boxes in place. */
  private _drawn = '';
  private _width = 0;
  private _told = '';

  constructor(private readonly _post: (message: PageMessage) => void) {
    document.addEventListener('click', (event) => this._click(event));
    document.addEventListener('keydown', (event) => this._key(event));
    this._query.addEventListener('input', () => this._search());
    this._related.addEventListener('change', () => this._toggleRelated());
    this._map.addEventListener('focusin', (event) => this._rove(event.target));
    window.addEventListener('message', (event: MessageEvent<HostMessage>) => this._receive(event.data));
    new ResizeObserver(() => {
      if (this._map.clientWidth !== this._width) this._draw();
    }).observe(this._map);
    this._post({ command: 'ready' });
  }

  private get _visit(): Visit | undefined {
    return this._visits[this._at];
  }

  private get _text(): string {
    return queryOf(this._query.value);
  }

  private _receive(message: HostMessage): void {
    if (message.command === 'analysing') this._busy.hidden = false;
    if (message.command === 'select') this._select(message.target);
    if (message.command === 'state') this._show(message.state, message.target);
  }

  // ---- a new analysis keeps the page, its scroll, its open lists and its focus

  private _show(state: PanelState, target: PanelTarget | undefined): void {
    const focused = this._body.contains(document.activeElement) || this._alerts.contains(document.activeElement);
    this._keep();
    this._busy.hidden = true;
    this._state = state;
    if (state.problem === undefined) {
      this._model = modelOf(state);
      this._carry();
    }
    this._render();
    this._restore(focused);
    if (state.problem === undefined && target !== undefined) this._select(target);
  }

  /**
   * The visits whose page still exists stay. When the current one is gone (a save with a syntax error is enough), all of
   * them are kept aside: they come back with it, unless the reader went somewhere else.
   */
  private _carry(): void {
    if (this._from !== undefined && !this._model.items.has(this._from)) this._start(undefined);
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
    this._visits = [this._visitOf(firstRoute(this._model))];
    this._at = 0;
  }

  private _visitOf(route: Route): Visit {
    const current = this._visit;
    const family = familyAt(route, this._model);
    // The reader who asked for the whole map, or for the links alone, keeps it from service to service.
    const same = current?.route.page === 'service' && familyAt(current.route, this._model) === family;
    return { route, related: same ? current.related : family?.small === false, sheetTop: 0, open: new Set() };
  }

  /** The host asks for a container or a service: a click in the tree, or on the line above the code. */
  private _select({ container, registration }: PanelTarget): void {
    if (registration !== undefined) return this._go({ page: 'service', item: itemId(container, registration) });
    const family = this._model.familyOf.get(container);
    if (family === undefined) return;
    this._go({ page: 'map', family: family.id });
    const lane = [...this._map.querySelectorAll<HTMLElement>('[data-lane]')].find((candidate) => candidate.dataset.lane === container);
    if (family.bands.length > 1) lane?.scrollIntoView({ block: 'start' });
  }

  private _keep(): void {
    const visit = this._visit;
    if (visit === undefined) return;
    visit.top = this._map.scrollTop;
    visit.sheetTop = this._sheet.scrollTop;
    visit.open = new Set([...document.querySelectorAll<HTMLElement>('details[open]')].map((list) => list.dataset.fold ?? ''));
    const { activeElement } = document;
    if (activeElement instanceof HTMLElement && activeElement.dataset.key !== undefined) visit.focus = activeElement.dataset.key;
  }

  private _go(asked: Route): void {
    const route = carried(asked, this._model);
    if (route === undefined) return;
    const searched = this._query.value !== '' || this._from !== undefined;
    const known = this._visit !== undefined && keyOf(this._visit.route) === keyOf(route);
    if (known && !searched) return;
    this._keep();
    this._start(undefined);
    if (!known) {
      this._lost = undefined;
      this._visits = [...this._visits.slice(0, this._at + 1), this._visitOf(route)];
      this._at += 1;
    }
    const [before, top] = [this._drawn, this._map.scrollTop];
    this._render();
    this._sheet.scrollTop = 0;
    this._map.scrollTop = this._drawn === before ? top : 0;
    this._reveal(this._drawn === before);
    this._land();
    this._tell(route);
  }

  private _move(step: -1 | 1): void {
    if (this._visits[this._at + step] === undefined) return;
    this._keep();
    this._start(undefined);
    this._at += step;
    this._render();
    this._restore(true);
    if (this._visit !== undefined) this._tell(this._visit.route);
  }

  private _restore(focus: boolean): void {
    const visit = this._visit;
    this._map.scrollTop = visit?.top ?? 0;
    if (visit !== undefined && visit.top === undefined) this._reveal(false);
    this._sheet.scrollTop = visit?.sheetTop ?? 0;
    if (focus) (withKey(this._body, visit?.focus) ?? withKey(this._alerts, visit?.focus) ?? this._first()).focus({ preventScroll: true });
  }

  /** The tree beside the editor follows the reader. */
  private _tell(route: Route): void {
    const item = route.page === 'service' ? this._model.items.get(route.item) : undefined;
    if (item === undefined) return;
    this._post({ command: 'selected', container: item.band, registration: item.id.slice(item.band.length + 1) });
  }

  // ---- the focus

  /** The focus goes to what the page is about, and a screen reader reads it. */
  private _land(): void {
    this._first().focus({ preventScroll: true });
  }

  private _first(): HTMLElement {
    return this._map.querySelector<HTMLElement>('.box.me') ?? this._body.querySelector<HTMLElement>('[data-first]') ?? this._map;
  }

  /** The selected box is on the screen: where it was when the boxes did not move, else in the upper half. */
  private _reveal(still: boolean): void {
    const box = this._map.querySelector<HTMLElement>('.box.me');
    if (box === null) return;
    if (still) return box.scrollIntoView({ block: 'nearest' });
    const [inside, around] = [box.getBoundingClientRect(), this._map.getBoundingClientRect()];
    if (inside.bottom > around.bottom || inside.top < around.top) this._map.scrollTop += inside.top - around.top - around.height * 0.4;
  }

  /** One box answers the Tab key; the arrows go to the others. */
  private _rove(target: EventTarget | null): void {
    if (!(target instanceof HTMLElement) || !target.matches('.box')) return;
    for (const other of this._map.querySelectorAll<HTMLElement>('.box[tabindex="0"]')) other.tabIndex = -1;
    target.tabIndex = 0;
  }

  // ---- drawing

  private _render(): void {
    const visit = this._visit;
    if (this._state === undefined || visit === undefined && this._state.problem === undefined) return;
    this._back.disabled = this._at <= 0;
    this._forward.disabled = this._at >= this._visits.length - 1;
    const { problem, failures } = this._state;
    const family = visit === undefined || problem !== undefined ? undefined : familyAt(visit.route, this._model);
    this._body.classList.toggle('alone', family === undefined);
    this._related.checked = visit?.related === true && visit.route.page === 'service';
    this._related.disabled = visit?.route.page !== 'service' || family === undefined;
    const several = family !== undefined && this._model.families.length > 1;
    this._crumbs.hidden = !several;
    this._crumbs.innerHTML = several ? `<button data-act="home" data-value="">Containers</button><b aria-hidden="true">›</b><span aria-current="page">${h(family.name)}</span>` : '';
    const open = visit?.open ?? new Set<string>();
    this._alerts.innerHTML = problem !== undefined ? '' : alertsOf(family, failures, this._model, open, visit === undefined ? undefined : this._shown(visit.route, family));
    this._sheet.innerHTML = family === undefined || visit === undefined ? '' : sheetOf(visit.route, family, this._model, open);
    for (const cut of this._sheet.querySelectorAll<HTMLElement>('pre')) cut.tabIndex = 0;
    this._draw();
    this._say(visit === undefined ? '' : this._words(visit.route));
  }

  /** The error the details already show. */
  private _shown(route: Route, family: Family | undefined): string | undefined {
    if (route.page === 'cause') return route.cause;
    return family === undefined || route.page !== 'service' ? undefined : family.causes.find((cause) => keyOf(routeOf(cause, family)) === keyOf(route))?.id;
  }

  private _words(route: Route): string {
    const item = route.page === 'service' ? this._model.items.get(route.item) : undefined;
    return item === undefined ? '' : `${item.name}: used by ${plural(item.users.length, 'service')}, needs ${plural(item.needs.length, 'service')}`;
  }

  /** Draws twice when the first drawing brings the scroll bar, which takes a part of the width. */
  private _draw(): void {
    this._drawOnce();
    if (this._map.clientWidth !== this._width) this._drawOnce();
  }

  private _drawOnce(): void {
    const visit = this._visit;
    if (this._state === undefined) return;
    this._width = this._map.clientWidth;
    if (this._state.problem !== undefined) {
      this._drawn = '';
      this._map.innerHTML = problemPage(this._state);
      return;
    }
    if (visit === undefined || this._width === 0) return;
    const { _model: model, _text: text } = this;
    const family = familyAt(visit.route, model);
    if (family === undefined) {
      this._drawn = '';
      this._map.innerHTML = text === '' ? homePage(model, this._state.failures.length > 0) : hitsPage(search(model.families, text), model);
      return;
    }
    // The end of a path is chosen on the whole map.
    const view = viewOf(visit.route, family, model, visit.related && this._from === undefined, text);
    const look = lookOf(visit.route, family, model, text);
    const note = text !== '' ? this._found(family, text) : view.kind === 'picture' && view.note !== undefined ? h(view.note) : '';
    const hint = note === '' ? '' : `<p class="hint">${note}</p>`;
    if (view.kind === 'picture') {
      const sizes = this._sizes(view.ids.flatMap((id) => model.items.get(id) ?? []));
      const drawn = drawPicture(view, family, model, look, { width: this._width, sizes });
      this._map.innerHTML = `${hint}<div class="picture">${drawn.html}</div>`;
      this._place(drawn, sizes);
    } else {
      this._map.innerHTML = hint + (view.kind === 'frames' ? drawFrames(view.item, family, model, look) : drawGrid(view, family, model, look, this._sections));
      for (const rack of this._map.querySelectorAll<HTMLElement>('.rack')) rack.style.setProperty('--box', `${this._wide(Number(rack.dataset.chars), 112, 215)}px`);
      const frames = this._map.querySelector<HTMLElement>('.frames');
      if (frames !== null) drawTrunk(frames);
    }
    const whole = view.kind === 'picture' ? view.ids.length === family.items.length : view.kind === 'grid' && view.keep === undefined;
    this._drawn = whole ? `all\n${family.id}` : `${keyOf(visit.route)}\n${text}`;
    const entry = this._map.querySelector<HTMLElement>('.box.me') ?? this._map.querySelector<HTMLElement>('.box:not(.dim)');
    if (entry !== null) entry.tabIndex = 0;
  }

  /** The policy of the page refuses a style in the markup: the places are set here. */
  private _place(drawn: ReturnType<typeof drawPicture>, sizes: Sizes): void {
    const picture = this._map.querySelector<HTMLElement>('.picture');
    if (picture === null) return;
    picture.style.height = `${drawn.height}px`;
    const lanes = new Map(drawn.bands.map((band) => [band.id, band]));
    const last = drawn.bands.at(-1);
    for (const lane of picture.querySelectorAll<HTMLElement>('.lane')) {
      const band = lanes.get(lane.dataset.lane ?? '');
      if (band === undefined) continue;
      lane.style.top = `${band.top}px`;
      if (band === last) lane.style.bottom = '0';
      else lane.style.height = `${band.bottom - band.top}px`;
    }
    for (const box of picture.querySelectorAll<HTMLElement>('.box')) {
      const spot = drawn.spots.get(box.dataset.box ?? '');
      if (spot === undefined) continue;
      box.style.left = `${spot.x - sizes.width / 2}px`;
      box.style.top = `${spot.y - sizes.height / 2}px`;
      box.style.width = `${sizes.width}px`;
      box.style.height = `${sizes.height}px`;
    }
  }

  private get _unit(): number {
    return Number.parseFloat(getComputedStyle(this._map).fontSize) || 13;
  }

  /** The width of `chars` letters of a name, its icon included. */
  private _wide(chars: number, least: number, most: number): number {
    const scale = this._unit / 13;
    return Math.round(Math.min(most * scale, Math.max(least * scale, chars * 6.7 * scale + 36)));
  }

  /** As wide as the longest name needs, up to a limit: the end of a longer one is cut. */
  private _sizes(items: readonly Item[]): Sizes {
    const scale = this._unit / 13;
    let widest = 0;
    if (this._pen !== null) {
      this._pen.font = `${this._unit * 0.92}px ${getComputedStyle(this._map).fontFamily}`;
      for (const { name, registrations } of items) widest = Math.max(widest, this._pen.measureText(name).width + (registrations.length > 1 ? 16 : 0));
    }
    const width = Math.round(Math.min(190 * scale, this._width - 24, Math.max(96 * scale, widest + 38)));
    return { width, height: Math.max(24, Math.round(this._unit * 1.85)), gapX: 18, gapY: 24, edge: 12, head: Math.round(38 * scale) };
  }

  // ---- what the reader does

  private _found(family: Family, text: string): string {
    const here = search([family], text).length;
    const others = search(this._model.families.filter((other) => other !== family), text).length;
    const words = here === 0 ? `No service matches “${h(this._query.value.trim())}”.` : `${plural(here, 'service')} of ${family.items.length}. Enter opens the best one.`;
    return others === 0 ? words : `${words} <button class="lnk" data-act="everywhere" data-value="">${others} in other containers</button>`;
  }

  private _search(): void {
    this._draw();
    this._map.scrollTop = 0;
    const visit = this._visit;
    if (this._text === '') {
      if (visit !== undefined) this._reveal(false);
      return this._say('');
    }
    const family = visit === undefined ? undefined : familyAt(visit.route, this._model);
    this._say(plural(search(family === undefined ? this._model.families : [family], this._text).length, 'match').replace(/chs$/, 'ches'));
  }

  /** `from`: the next service the reader chooses is the end of a path that starts there. */
  private _start(from: string | undefined): void {
    this._from = from;
    this._query.value = '';
    const name = from === undefined ? undefined : this._model.items.get(from)?.name;
    this._query.placeholder = name === undefined ? 'Find a service' : `Path from ${name} to…`;
    this._query.setAttribute('aria-label', this._query.placeholder);
    this._query.classList.toggle('from', name !== undefined);
  }

  private _best(): void {
    const route = this._visit?.route;
    const family = route === undefined ? undefined : familyAt(route, this._model);
    const best = search(family === undefined ? this._model.families : [family], this._text).find(({ id }) => id !== this._from);
    if (best !== undefined) this._choose(best.id);
  }

  private _choose(item: string): void {
    this._go(this._from === undefined || this._from === item ? { page: 'service', item } : { page: 'path', from: this._from, to: item });
  }

  private _toggleRelated(): void {
    const visit = this._visit;
    if (visit === undefined) return;
    visit.related = this._related.checked;
    this._start(undefined);
    this._draw();
    this._map.scrollTop = 0;
    this._reveal(false);
  }

  private _click(event: MouseEvent): void {
    const control = event.target instanceof Element ? event.target.closest<HTMLElement>('button') : null;
    if (control === null) return;
    if (control === this._back) this._move(-1);
    else if (control === this._forward) this._move(1);
    else this._act(control.dataset.act ?? '', control.dataset.value ?? '', control.dataset.key);
  }

  private _act(name: string, value: string, key: string | undefined): void {
    const route = this._visit?.route;
    const family = route === undefined ? undefined : familyAt(route, this._model);
    switch (name) {
      case 'home': return this._go({ page: 'home' });
      case 'map': return this._go({ page: 'map', family: value });
      case 'unused': return this._go({ page: 'unused', family: value });
      case 'service': return this._choose(value);
      case 'refresh': return this._post({ command: 'refresh' });
      case 'everywhere': {
        const text = this._query.value;
        this._go({ page: 'home' });
        this._query.value = text;
        this._query.focus();
        return this._search();
      }
      case 'cause': {
        const cause = family?.causes.find(({ id }) => id === value);
        return cause === undefined || family === undefined ? undefined : this._go(routeOf(cause, family));
      }
      case 'section': {
        const header = withKey(this._map, key);
        this._sections.set(value, header?.getAttribute('aria-expanded') !== 'true');
        const top = this._map.scrollTop;
        this._draw();
        this._map.scrollTop = top;
        return withKey(this._map, key)?.focus({ preventScroll: true });
      }
      case 'from': {
        this._start(value);
        this._draw();
        this._reveal(false);
        return this._query.focus();
      }
      case 'open': {
        const [path, start, end] = JSON.parse(value) as [string, number, number];
        return this._post({ command: 'openFile', path, start, end });
      }
      case 'generated': {
        // The id of one registration of a multi token is not the one of its box.
        const band = this._model.items.get(value)?.band;
        if (band !== undefined) this._post({ command: 'generated', container: band, registration: value.slice(band.length + 1) });
      }
    }
  }

  private _key(event: KeyboardEvent): void {
    if (event.metaKey || event.ctrlKey) return;
    const typing = event.target === this._query;
    if (event.altKey) {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      this._move(event.key === 'ArrowLeft' ? -1 : 1);
    } else if (typing) this._typed(event);
    else if (event.key === '/') {
      event.preventDefault();
      this._query.focus();
    } else {
      const area = [this._sheet, this._alerts].find((candidate) => candidate.contains(document.activeElement)) ?? this._map;
      if (moveFocus(area, event.key)) event.preventDefault();
    }
  }

  private _typed(event: KeyboardEvent): void {
    if (event.key === 'Enter') this._best();
    if (event.key === 'ArrowDown') {
      const first = this._map.querySelector<HTMLElement>('.box:not(.dim), .row');
      if (first === null) return;
      event.preventDefault();
      first.focus();
    }
    if (event.key === 'Escape') {
      this._start(undefined);
      this._draw();
      this._reveal(false);
      this._land();
    }
  }

  private _say(text: string): void {
    if (text !== this._told) this._live.textContent = text;
    this._told = text;
  }
}

const host = acquireVsCodeApi();
new Panel((message) => host.postMessage(message));
