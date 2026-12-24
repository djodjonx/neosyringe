import type { PanelFailure, PanelState } from '../panel/protocol';
import type { Model } from './model';
import type { Route } from './route';

/** What a page needs besides its route. */
export interface Context {
  model: Model;
  failures: readonly PanelFailure[];
  /** The lists the reader left open on this page. */
  open: ReadonlySet<string>;
}

export function pageOf(_route: Route, _context: Context): string {
  return '';
}

export function problemPage(_state: PanelState): string {
  return '';
}

export function crumbsOf(_route: Route, _model: Model): string {
  return '';
}
