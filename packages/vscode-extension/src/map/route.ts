import { errorsOf, missingId, type Cause, type Family, type Model } from './model';

/** What the panel shows. The ids are the ones of the model: they stay from one analysis to the next. */
export type Route =
  | { page: 'home' }
  | { page: 'map'; family: string }
  | { page: 'service'; item: string }
  | { page: 'path'; from: string; to: string }
  | { page: 'unused'; family: string }
  | { page: 'cause'; family: string; cause: string };

/** Where a panel nobody has moved in yet starts: on what stops the build, else on the map, else on the list of the containers. */
export function firstRoute(model: Model): Route {
  const [family, ...others] = model.families;
  if (family === undefined || others.length > 0) return { page: 'home' };
  const [error] = errorsOf(family);
  return error === undefined ? { page: 'map', family: family.id } : routeOf(error, family);
}

/** The missing service, else the registration the analyzer refuses, else the words of the analyzer alone. */
export function routeOf(cause: Cause, family: Family): Route {
  const refused = cause.diagnostics.flatMap(({ place }) => family.items.filter(({ registrations }) => registrations.some(([, registration]) =>
    registration.place?.file === place.file && place.start >= registration.place.start && place.start < registration.place.end)));
  const item = cause.item ?? refused[0]?.id;
  return item === undefined ? { page: 'cause', family: family.id, cause: cause.id } : { page: 'service', item };
}

/** One text per page: what two visits of the same page share. */
export const keyOf = (route: Route): string => Object.values(route).join('\n>\n');

export function familyAt(route: Route, model: Model): Family | undefined {
  if (route.page === 'home') return undefined;
  const item = route.page === 'service' ? route.item : route.page === 'path' ? route.from : undefined;
  return model.familyOf.get(item === undefined ? ('family' in route ? route.family : '') : (model.items.get(item)?.band ?? ''));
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
    case 'cause': {
      // The error is corrected: its container is what the reader wants to see then.
      const family = model.familyOf.get(route.family);
      if (family === undefined) return undefined;
      return family.causes.some(({ id }) => id === route.cause) ? { ...route, family: family.id } : { page: 'map', family: family.id };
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
  }
}

/** The id an item has now. The second registration of a multi token gives the box of the token. */
function carriedItem(id: string, model: Model): string | undefined {
  const cut = id.lastIndexOf('\n');
  const [band, token] = [id.slice(0, cut), id.slice(cut + 1)];
  const other = token.startsWith('?') ? `${band}\n${token.slice(1)}` : missingId(band, token);
  return (model.items.get(id) ?? model.items.get(other))?.id;
}
