import { h, icon, iconOf, num, wrap } from './html';
import type { Family, Item, Model } from './model';
import { search, type Hit } from './search';

export interface SearchHost {
  model: () => Model;
  /** The containers the search looks in first: the ones on the screen, or all of them. */
  families: (from: Item | undefined) => readonly Family[];
  take: (hit: Hit, from: Item | undefined) => void;
  /** The reader leaves the box without a choice. */
  leave: () => void;
  say: (text: string) => void;
}

/** The field at the top: it goes to a service or a folder, or chooses the end of a path. */
export class SearchBox {
  private _hits: Hit[] = [];
  private _at = 0;
  private _from: Item | undefined;

  constructor(private readonly _input: HTMLInputElement, private readonly _pop: HTMLElement, private readonly _list: HTMLElement, private readonly _note: HTMLElement, private readonly _host: SearchHost) {
    _input.addEventListener('input', () => this._search());
    _input.addEventListener('blur', () => this._hide());
    _input.addEventListener('focus', () => {
      if (_input.value !== '') this._search();
    });
    _input.addEventListener('keydown', (event) => this._key(event));
    // The field keeps the focus while the reader points at a line.
    _pop.addEventListener('mousedown', (event) => event.preventDefault());
    _pop.addEventListener('click', (event) => {
      const option = event.target instanceof Element ? event.target.closest<HTMLElement>('[role=option]') : null;
      if (option !== null) this._take(this._hits[Number(option.dataset.index)]);
    });
    this.reset();
  }

  /** `from`: the next choice is the end of a path that starts there. */
  reset(from?: Item): void {
    this._hide();
    this._from = from;
    this._input.value = '';
    this._input.placeholder = from === undefined ? 'Go to a service or a folder ( / )' : `Path from ${from.name} to…`;
    this._input.setAttribute('aria-label', this._input.placeholder);
    this._input.classList.toggle('from', from !== undefined);
  }

  focus(): void {
    this._input.focus();
  }

  private _search(): void {
    const text = this._input.value;
    if (text.trim() === '') {
      this._hide();
      this._host.say('');
      return;
    }
    const model = this._host.model();
    const options = this._from === undefined ? { folders: true } : { folders: false, without: this._from.id };
    const { hits, total } = search(model, this._host.families(this._from), text, options);
    this._hits = hits;
    this._list.innerHTML = hits.map((hit, index) => optionOf(hit, index, model)).join('');
    const note = total === 0 ? `Nothing matches “${text}”.` : total > hits.length ? `${num(total)} matches, ${hits.length} shown.` : '';
    this._note.textContent = note;
    this._host.say(note === '' ? `${num(total)} ${total === 1 ? 'match' : 'matches'}` : note);
    this._pop.hidden = false;
    this._input.setAttribute('aria-expanded', 'true');
    this._select(0);
  }

  private _hide(): void {
    this._pop.hidden = true;
    this._hits = [];
    this._input.setAttribute('aria-expanded', 'false');
    this._input.removeAttribute('aria-activedescendant');
  }

  private _select(index: number): void {
    this._at = index;
    for (const [rank, option] of [...this._list.children].entries()) {
      option.setAttribute('aria-selected', String(rank === index));
      if (rank === index) option.scrollIntoView({ block: 'nearest' });
    }
    if (this._hits.length > 0) this._input.setAttribute('aria-activedescendant', `hit${index}`);
    else this._input.removeAttribute('aria-activedescendant');
  }

  private _take(hit: Hit | undefined): void {
    if (hit === undefined) return;
    const from = this._from;
    this.reset();
    this._host.take(hit, from);
  }

  private _key(event: KeyboardEvent): void {
    if (event.altKey) return;
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (step !== 0 && this._hits.length > 0) {
      event.preventDefault();
      this._select((this._at + step + this._hits.length) % this._hits.length);
    } else if (event.key === 'Enter') {
      this._take(this._hits[this._at]);
    } else if (event.key === 'Escape') {
      this.reset();
      this._host.leave();
    }
  }
}

function optionOf(hit: Hit, index: number, model: Model): string {
  const open = `<div role="option" id="hit${index}" data-index="${index}">`;
  if (hit.kind === 'folder') return `${open}${icon('folder')}<span>${wrap(hit.path)}<small>${h(model.bands.get(hit.band)?.name ?? '')}</small></span></div>`;
  const { item } = hit;
  const where = item.state === 'missing' ? 'not registered' : (model.bands.get(item.band)?.name ?? '');
  const notes = [where, item.provider ?? '', item.dir].filter((note) => note !== '').join(', ');
  return `${open}${iconOf(item)}<span>${wrap(item.name)}<small>${wrap(notes)}</small></span></div>`;
}
