import type { Model } from './model';

/** A page of the panel. The ids are the ones of the model: they stay from one analysis to the next. */
export type Route =
  | { page: 'home' }
  | { page: 'map'; family: string; pick?: string; band?: string }
  | { page: 'service'; item: string }
  | { page: 'folder'; band: string; path: string; own: boolean }
  | { page: 'path'; from: string; to: string }
  | { page: 'unused'; family: string };

export function firstRoute(_model: Model): Route {
  return { page: 'home' };
}

export function keyOf(_route: Route): string {
  return '';
}

export function carried(_route: Route, _model: Model): Route | undefined {
  return undefined;
}
