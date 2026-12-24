import { describe, expect, it } from 'vitest';
import { itemId, modelOf, type Family, type Model } from '../src/map/model';
import type { Route } from '../src/map/route';
import { queryOf } from '../src/map/search';
import { drawFrames, drawGrid, lookOf, viewOf, type View } from '../src/map/views';
import type { PanelRegistration, PanelState } from '../src/panel/protocol';
import { bigContainer, box, missing, reg, stateOf } from './helpers/states';

interface Shown {
  model: Model;
  family: Family;
}

function shownOf(state: PanelState): Shown {
  const model = modelOf(state);
  const [family] = model.families;
  return family === undefined ? expect.fail('no container') : { model, family };
}
const at = (name: string): Route => ({ page: 'service', item: itemId('app', name) });
const view = ({ model, family }: Shown, route: Route, related = false, text = ''): View => viewOf(route, family, model, related, queryOf(text));
const MAP: Route = { page: 'map', family: 'app' };
const named = ({ model }: Shown, ids: Iterable<string>): string[] => [...ids].map((id) => model.items.get(id)?.name ?? id);
const textOf = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

/** `count` services that all need `Hub`, each folder of `perFolder` of them. */
const hub = (count: number, perFolder = count, others = 0): Shown => shownOf(stateOf([box('app', [
  reg('Hub', [], { source: 'src/core/hub.ts' }),
  ...Array.from({ length: count }, (_, index) => reg(`User${index}`, ['Hub'], { source: `src/area${String(Math.floor(index / perFolder)).padStart(2, '0')}/u${index}.ts` })),
  ...Array.from({ length: others }, (_, index) => reg(`Other${index}`, [], { source: `src/rest/o${index}.ts` })),
])]));

describe('what the map shows', () => {
  it('forty services have all their lines, forty-one are sorted by folder', () => {
    const small = view(shownOf(stateOf([bigContainer('app', 40, 5)])), MAP);
    expect(small).toMatchObject({ kind: 'picture' });
    expect(small.kind === 'picture' && [small.ids.length, small.edges.length]).toEqual([40, 39]);
    expect(view(shownOf(stateOf([bigContainer('app', 41, 5)])), MAP)).toEqual({ kind: 'grid' });
  });

  it('related only: the whole path up to thirty services, then the direct links with a note', () => {
    const whole = view(shownOf(stateOf([bigContainer('app', 30, 5)])), at('Service3'), true);
    expect(whole.kind === 'picture' && [whole.ids.length, whole.note]).toEqual([30, undefined]);
    const big = shownOf(stateOf([bigContainer('app', 31, 5)]));
    const direct = view(big, at('Service3'), true);
    expect(direct.kind === 'picture' && [named(big, direct.ids), direct.note]).toEqual([['Service3', 'Service2', 'Service4'], 'Direct links only. The whole path has 31 services.']);
  });

  it('eight users are drawn one by one, nine are in frames, when the path is too long to draw', () => {
    const around = (count: number): View => {
      const chain = Array.from({ length: 30 }, (_, index) => reg(`N${index}`, index < 29 ? [`N${index + 1}`] : []));
      return view(shownOf(stateOf([box('app', [reg('Hub', ['N0']), ...chain, ...Array.from({ length: count }, (_, index) => reg(`U${index}`, ['Hub']))])])), at('Hub'), true);
    };
    expect(around(8).kind).toBe('picture');
    expect(around(9)).toMatchObject({ kind: 'frames', item: { name: 'Hub' } });
  });

  it('a text keeps the whole map of a small container, and only what it finds in a big one', () => {
    expect(view(shownOf(stateOf([bigContainer('app', 40, 5)])), MAP, false, 'service3').kind).toBe('picture');
    const big = shownOf(stateOf([bigContainer('app', 41, 5)]));
    const found = view(big, MAP, false, 'service40');
    expect(found.kind === 'grid' && named(big, found.keep ?? [])).toEqual(['Service40']);
  });

  it('a path has its chain only, one line per step, whichever way it goes', () => {
    const shown = shownOf(stateOf([bigContainer('app', 50, 5)]));
    for (const route of [{ page: 'path', from: itemId('app', 'Service2'), to: itemId('app', 'Service4') }, { page: 'path', from: itemId('app', 'Service4'), to: itemId('app', 'Service2') }] as const) {
      const path = view(shown, route);
      expect(path.kind === 'picture' && [named(shown, path.ids), path.edges.length]).toEqual([['Service2', 'Service3', 'Service4'], 2]);
    }
    const none = view(hub(41), { page: 'path', from: itemId('app', 'User0'), to: itemId('app', 'User1') });
    expect(none.kind === 'picture' && [none.ids.length, none.edges.length]).toEqual([2, 0]);
  });

  it('the services nobody asks for are the only ones on their page', () => {
    const shown = shownOf(stateOf([bigContainer('app', 5, 5)]));
    const unused = view(shown, { page: 'unused', family: 'app' });
    expect(unused.kind === 'grid' && named(shown, unused.keep ?? [])).toEqual(['Service0']);
  });
});

describe('what stands out', () => {
  const shown = shownOf(stateOf([box('app', [reg('Top', ['Mid']), reg('Mid', ['Low', 'Lost']), reg('Low'), reg('Alone')], { diagnostics: [missing('Lost', 'Mid')] })]));
  const look = (route: Route, text = '') => lookOf(route, shown.family, shown.model, queryOf(text));

  it('the direct links are near, the rest of the path is plain, everything else is dimmed', () => {
    const { selected, near, dim } = look(at('Top'));
    expect(selected).toBe(itemId('app', 'Top'));
    expect(named(shown, near)).toEqual(['Mid']);
    expect(['Top', 'Mid', 'Low', 'Alone'].map((name) => dim(itemId('app', name)))).toEqual([false, false, false, true]);
  });

  it('nothing is dimmed with nothing selected, and a text dims what it does not find', () => {
    expect(look(MAP).dim(itemId('app', 'Alone'))).toBe(false);
    expect(look(at('Top'), 'alone').dim(itemId('app', 'Alone'))).toBe(false);
    expect(look(at('Top'), 'alone').dim(itemId('app', 'Top'))).toBe(true);
  });

  it('the services an error stops are marked, a warning marks nothing', () => {
    expect(named(shown, look(MAP).stopped)).toEqual(['Mid']);
    const careful = shownOf(stateOf([box('app', [reg('Mid', ['Lost'])], { diagnostics: [missing('Lost', 'Mid', { severity: 'warning' })] })]));
    expect(lookOf(MAP, careful.family, careful.model, '').stopped.size).toBe(0);
  });
});

describe('every service, by folder', () => {
  const grid = (shown: Shown, route: Route = MAP, opened = new Map<string, boolean>(), text = ''): string => {
    const what = view(shown, route, false, text);
    return what.kind === 'grid' ? drawGrid(what, shown.family, shown.model, lookOf(route, shown.family, shown.model, queryOf(text)), opened) : expect.fail(what.kind);
  };
  const open = (html: string): number => html.match(/aria-expanded="true"/g)?.length ?? 0;

  it('three hundred services are all on the page, three hundred and one are in closed folders', () => {
    const fits = grid(shownOf(stateOf([bigContainer('app', 300, 10)])));
    expect([open(fits), fits.match(/data-box=/g)?.length]).toEqual([10, 300]);
    const closed = grid(shownOf(stateOf([bigContainer('app', 301, 10)])));
    expect([open(closed), closed.match(/data-box=/g)]).toEqual([0, null]);
  });

  it('the folder of the selected service is open, until the reader closes it', () => {
    const shown = shownOf(stateOf([bigContainer('app', 400, 10)]));
    const html = grid(shown, at('Service3'));
    expect(open(html)).toBe(1);
    expect(html).toContain('aria-pressed="true"');
    const [, id = ''] = /data-act="section" data-value="([^"]+)" [^>]*aria-expanded="true"/.exec(html) ?? [];
    expect(open(grid(shown, at('Service3'), new Map([[id, false]])))).toBe(0);
  });

  it('a folder says how many of its services are linked to the selected one, or found', () => {
    const shown = shownOf(stateOf([bigContainer('app', 100, 5)]));
    expect(textOf(grid(shown, at('Service6')))).toContain('area0 20 1 related');
    expect(textOf(grid(shown, MAP, new Map(), 'service77'))).toContain('area2 1 of 20');
  });

  it('a container that registers nothing says so, and leaves the page to a search', () => {
    const shown = shownOf(stateOf([bigContainer('app', 60, 5), box('empty', [], { parent: 'app' })]));
    expect(textOf(grid(shown))).toContain('empty child of app Registers nothing yet.');
    expect(grid(shown, MAP, new Map(), 'service3')).not.toContain('Registers nothing yet.');
  });
});

describe('a service with many neighbours', () => {
  const frames = (shown: Shown, name: string): string[] => {
    const item = shown.model.items.get(itemId('app', name)) ?? expect.fail(name);
    const html = drawFrames(item, shown.family, shown.model, lookOf(at(name), shown.family, shown.model, ''));
    return [...html.matchAll(/<h4>(.*?)<\/h4>/g)].map(([, title = '']) => textOf(title));
  };

  it('its users are in one frame per folder, the fullest first', () => {
    const users: PanelRegistration[] = [['a', 5], ['b', 9], ['c', 6]].flatMap(([folder, count]) => Array.from({ length: Number(count) }, (_, index) => reg(`${folder}${index}`, ['Hub'], { source: `src/${folder}/x${index}.ts` })));
    expect(frames(shownOf(stateOf([box('app', [reg('Hub', [], { source: 'src/z/hub.ts' }), ...users])])), 'Hub')).toEqual(['b 9', 'c 6', 'a 5']);
  });

  it('six frames are all shown; with a seventh the small ones share one', () => {
    expect(frames(hub(12, 2), 'Hub')).toHaveLength(6);
    expect(frames(hub(14, 2), 'Hub')).toEqual(['7 other folders 14']);
  });

  it('what is missing and what comes from another container have a frame of their own', () => {
    const shown = shownOf(stateOf([
      box('root', [reg('Pool', [], { source: 'src/db/pool.ts' })]),
      box('app', [reg('Hub', ['Pool', 'Lost', 'Near'], { source: 'src/z/hub.ts' }), reg('Near', [], { source: 'src/near/n.ts' })], { parent: 'root', inherited: ['Pool'] }),
    ]));
    expect(frames(shown, 'Hub')).toEqual(['not registered 1', 'near 1', 'db src 1 in root']);
  });
});
