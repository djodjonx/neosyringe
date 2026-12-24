import { missingId, type Model } from './model';

/** A page of the panel. The ids are the ones of the model: they stay from one analysis to the next. */
export type Route =
  | { page: 'home' }
  | { page: 'map'; family: string; pick?: string; band?: string }
  | { page: 'service'; item: string }
  | { page: 'folder'; band: string; path: string; own: boolean }
  | { page: 'path'; from: string; to: string }
  | { page: 'unused'; family: string };

/** The page of a panel nobody has moved in yet: the map when there is one picture, else the list. */
export function firstRoute(model: Model): Route {
  const [family, ...others] = model.families;
  return family === undefined || others.length > 0 ? { page: 'home' } : { page: 'map', family: family.id };
}

/** One text per page: what two visits of the same page share. */
export function keyOf(route: Route): string {
  switch (route.page) {
    case 'home': return 'home';
    case 'map': return `map\n${route.family}`;
    case 'unused': return `unused\n${route.family}`;
    case 'service': return `service\n${route.item}`;
    case 'path': return `path\n${route.from}\n>\n${route.to}`;
    case 'folder': return `folder\n${route.band}\n${route.path}\n${route.own}`;
  }
}

/**
 * The same page after a new analysis, or `undefined` when what it showed is gone. A missing service that is registered now
 * gives the page of the service, and one that is not any more gives the page of what is missing.
 */
export function carried(route: Route, model: Model): Route | undefined {
  switch (route.page) {
    case 'home': return model.families.length > 1 ? route : firstRoute(model);
    case 'map':
    case 'unused': {
      const family = model.familyOf.get(route.family);
      return family === undefined ? undefined : { ...route, family: family.id };
    }
    case 'service': {
      const item = carriedItem(route.item, model);
      return item === undefined ? undefined : { page: 'service', item };
    }
    case 'path': {
      const from = carriedItem(route.from, model);
      const to = carriedItem(route.to, model);
      return from === undefined || to === undefined ? undefined : { page: 'path', from, to };
    }
    case 'folder': {
      const { band, path } = route;
      const family = model.familyOf.get(band);
      return family?.items.some((item) => item.band === band && (path === '' || item.dir === path || item.dir.startsWith(`${path}/`))) ? route : undefined;
    }
  }
}

function carriedItem(id: string, model: Model): string | undefined {
  if (model.items.has(id)) return id;
  const cut = id.lastIndexOf('\n');
  const [band, token] = [id.slice(0, cut), id.slice(cut + 1)];
  const other = token.startsWith('?') ? `${band}\n${token.slice(1)}` : missingId(band, token);
  return model.items.has(other) ? other : undefined;
}
