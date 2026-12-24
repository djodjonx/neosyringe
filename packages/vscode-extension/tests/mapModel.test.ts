import { beforeEach, describe, expect, it } from 'vitest';
import { across, itemsIn, labelOf, split } from '../src/map/folders';
import { chain, itemId, missingId, modelOf, reach, type Family, type Model } from '../src/map/model';
import { near, pictureOf, widthOf } from '../src/map/rows';
import { score, search, type Hit } from '../src/map/search';
import { bigContainer, box, missing, reg, stateOf } from './helpers/states';

function only(model: Model): Family {
  const [family, ...others] = model.families;
  if (family === undefined || others.length > 0) return expect.fail(`${model.families.length} families`);
  return family;
}

const names = (model: Model, ids: Iterable<string> | undefined): string[] => [...(ids ?? [])].map((id) => model.items.get(id)?.name ?? id);
const rowNames = (family: Family): string[] => pictureOf(family).rows.map((row) => row.item?.name ?? labelOf(row.folder ?? { path: '?', own: false }));

describe('the containers of the map', () => {
  it('a child is above its parent and takes its services from it', () => {
    const model = modelOf(stateOf([
      box('app', [reg('Pool')]),
      box('requests', [reg('Api', ['Pool'])], { parent: 'app', inherited: ['Pool'] }),
    ]));
    const family = only(model);
    expect(family.bands.map((band) => [band.name, band.parent])).toEqual([['requests', 'app'], ['app', undefined]]);
    expect(model.items.get(itemId('requests', 'Api'))?.needs).toEqual([itemId('app', 'Pool')]);
    expect(names(model, model.items.get(itemId('app', 'Pool'))?.users)).toEqual(['Api']);
    expect(family.items).toHaveLength(2);
  });

  it('a service of the child hides the one of its parent', () => {
    const model = modelOf(stateOf([box('app', [reg('Pool')]), box('requests', [reg('Pool'), reg('Api', ['Pool'])], { parent: 'app', inherited: ['Pool'] })]));
    expect(model.items.get(itemId('requests', 'Api'))?.needs).toEqual([itemId('requests', 'Pool')]);
  });

  it('a grandparent answers through a parent', () => {
    const model = modelOf(stateOf([
      box('app', [reg('Pool')]),
      box('middle', [reg('Other')], { parent: 'app', inherited: ['Pool'] }),
      box('requests', [reg('Api', ['Pool'])], { parent: 'middle', inherited: ['Pool', 'Other'] }),
    ]));
    expect(only(model).bands.map((band) => band.name)).toEqual(['requests', 'middle', 'app']);
    expect(model.items.get(itemId('requests', 'Api'))?.needs).toEqual([itemId('app', 'Pool')]);
  });

  it('a token of a parent the project does not declare has a band of its own, and is not missing', () => {
    const model = modelOf(stateOf([box('requests', [reg('Api', ['Pool_6b3ae089'])], { inherited: ['Pool_6b3ae089'] })]));
    const family = only(model);
    expect(family.items.map((item) => [item.name, item.state])).toEqual([['Api', 'registered'], ['Pool', 'outside']]);
    expect(family.bands.map((band) => band.outside ?? false)).toEqual([false, true]);
    expect(family.bands[0]?.parent).toBe(family.bands[1]?.id);
  });

  it('a token nobody provides is one missing service, whatever the number of its users', () => {
    const model = modelOf(stateOf([box('app', [reg('A', ['Audit']), reg('B', ['Audit', 'Audit'])])]));
    const audit = model.items.get(missingId('app', 'Audit'));
    expect(audit?.state).toBe('missing');
    expect(names(model, audit?.users)).toEqual(['A', 'B']);
    expect(only(model).items).toHaveLength(3);
  });

  it('an optional dependency nobody provides is not a missing service', () => {
    const model = modelOf(stateOf([box('app', [reg('A', ['Audit'], { optional: ['Audit'] })])]));
    expect(only(model).items).toHaveLength(1);
    expect(model.items.get(itemId('app', 'A'))?.absent).toEqual(['Audit']);
  });

  it('a multi token leads to each of its registrations', () => {
    const plugin = (provider: string) => reg('Plugin', [], { multi: true, provider });
    const model = modelOf(stateOf([box('app', [reg('Router', ['Plugin']), plugin('One'), plugin('Two')])]));
    expect(model.items.get(itemId('app', 'Router'))?.needs.map((id) => model.items.get(id)?.provider)).toEqual(['One', 'Two']);
  });

  it('two containers with no link are two families, and parents in a cycle end', () => {
    expect(modelOf(stateOf([box('a', [reg('A')]), box('b', [reg('B')])])).families.map((family) => family.name)).toEqual(['a', 'b']);
    const cycle = modelOf(stateOf([box('a', [reg('A')], { parent: 'b' }), box('b', [reg('B')], { parent: 'a' })]));
    expect(cycle.families.flatMap((family) => family.bands.map((band) => band.name)).sort()).toEqual(['a', 'b']);
    expect(modelOf({ projects: [] }).families).toEqual([]);
  });

  it('forty services are drawn one by one, forty-one are not', () => {
    expect(only(modelOf(stateOf([bigContainer('app', 40, 5)]))).small).toBe(true);
    expect(only(modelOf(stateOf([bigContainer('app', 41, 5)]))).small).toBe(false);
    expect(only(modelOf(stateOf([box('app', [])]))).small).toBe(true);
  });
});

describe('the causes of the errors', () => {
  it('fifty diagnostics of one missing service are one cause, before the others and the warnings', () => {
    const users = Array.from({ length: 50 }, (_, index) => `S${index}`);
    const other = missing('x', 'y', { code: 'NEO_CYCLE', message: 'a cycle', token: undefined });
    const warning = missing('x', 'y', { code: 'NEO_CYCLE', message: 'careful', severity: 'warning', token: undefined });
    const family = only(modelOf(stateOf([box('app', users.map((name) => reg(name, ['Audit'])), {
      diagnostics: [warning, other, ...users.map((name) => missing('Audit', name))],
    })])));
    expect(family.causes.map((cause) => [cause.item ?? cause.diagnostics[0]?.message, cause.diagnostics.length])).toEqual([
      [missingId('app', 'Audit'), 50], ['a cycle', 1], ['careful', 1],
    ]);
  });

  it('an error no container owns is in the family, with no container', () => {
    const family = only(modelOf(stateOf([box('app', [reg('A')])], { diagnostics: [missing('B', 'C')] })));
    expect(family.causes.map((cause) => [cause.band, cause.item])).toEqual([[undefined, undefined]]);
  });

  it('one token missing in two containers is two causes', () => {
    const family = only(modelOf(stateOf([
      box('app', [reg('A', ['Audit'])], { diagnostics: [missing('Audit', 'A')] }),
      box('child', [reg('B', ['Audit'])], { parent: 'app', diagnostics: [missing('Audit', 'B')] }),
    ])));
    expect(new Set(family.causes.map((cause) => cause.item)).size).toBe(2);
  });
});

describe('links between services', () => {
  const model = modelOf(stateOf([box('app', [
    reg('Top', ['Left', 'Right']), reg('Left', ['Bottom']), reg('Right', ['Bottom']), reg('Bottom', ['Top']), reg('Alone'),
  ])]));
  const id = (name: string): string => itemId('app', name);

  it('everything reached is counted once, and a cycle ends', () => {
    expect(names(model, reach(model, id('Top'), 'needs')).sort()).toEqual(['Bottom', 'Left', 'Right']);
    expect(names(model, reach(model, id('Left'), 'users')).sort()).toEqual(['Bottom', 'Right', 'Top']);
    expect(reach(model, id('Alone'), 'needs').size).toBe(0);
    expect(reach(model, 'nobody', 'needs').size).toBe(0);
  });

  it('the shortest chain is given with the number of chains as short', () => {
    const found = chain(model, id('Top'), id('Bottom'));
    expect(names(model, found?.ids)).toEqual(['Top', 'Left', 'Bottom']);
    expect(found?.ways).toBe(2);
    expect(names(model, chain(model, id('Left'), id('Bottom'))?.ids)).toEqual(['Left', 'Bottom']);
  });

  it('there is no chain between two services with no link, and none longer than itself from one to itself', () => {
    expect(chain(model, id('Alone'), id('Top'))).toBeUndefined();
    expect(chain(model, id('Top'), id('Alone'))).toBeUndefined();
    expect(names(model, chain(model, id('Top'), id('Top'))?.ids)).toEqual(['Top']);
  });
});

describe('the folders of a big container', () => {
  let family: Family;
  beforeEach(() => {
    family = only(modelOf(stateOf([bigContainer('app', 200, 10)])));
  });

  it('the biggest folder is split until no row is above thirty services', () => {
    const folders = split(family.items);
    expect(folders).toHaveLength(10);
    expect(folders.reduce((sum, folder) => sum + folder.items.length, 0)).toBe(200);
    expect(labelOf(folders[0] ?? { path: '', own: false })).toBe('src/area0');
  });

  it('the services directly in a folder keep a row beside its sub-folders, and only then', () => {
    const items = only(modelOf(stateOf([box('app', [
      reg('Root', [], { source: 'src/root.ts' }), reg('A', [], { source: 'src/a/a.ts' }), reg('B', [], { source: 'src/b/b.ts' }),
    ])]))).items;
    expect(split(items).map(labelOf)).toEqual(['src, directly', 'src/a', 'src/b']);
    expect(split(items.slice(0, 1)).map(labelOf)).toEqual(['src']);
    expect(split([])).toEqual([]);
  });

  it('a split that would give too many rows is not made', () => {
    const wide = only(modelOf(stateOf([box('app', [
      ...Array.from({ length: 60 }, (_, index) => reg(`X${index}`, [], { source: `src/x/f${index}/x.ts` })),
      ...Array.from({ length: 5 }, (_, index) => reg(`Y${index}`, [], { source: `src/y/y${index}.ts` })),
    ])])));
    expect(split(wide.items).map(labelOf)).toEqual(['src/x', 'src/y']);
  });

  it('eighty modules side by side are twenty-one rows and one for the others', () => {
    const modules = (count: number) => split(only(modelOf(stateOf([box('app', Array.from({ length: count * 2 }, (_, index) =>
      reg(`M${index}`, [], { source: `src/modules/m${index % count}/m.ts` })))]))).items);
    const folders = modules(80);
    expect(folders).toHaveLength(22);
    expect(labelOf(folders.at(-1) ?? { path: '', own: false })).toBe('src/modules, 59 other folders');
    expect(folders.reduce((sum, folder) => sum + folder.items.length, 0)).toBe(160);
    expect(modules(22).map((folder) => folder.others)).toEqual(Array.from({ length: 22 }, () => undefined));
    expect(modules(23).at(-1)?.others).toBe(2);
  });

  it('a folder holds its sub-folders, or only itself when it says so, and no other folder with its prefix', () => {
    const items = only(modelOf(stateOf([box('app', [
      reg('A', [], { source: 'src/a/a.ts' }), reg('Deep', [], { source: 'src/a/b/d.ts' }), reg('Near', [], { source: 'src/ab/n.ts' }),
    ])]))).items;
    const inside = (path: string, own: boolean) => itemsIn(items, 'app', { path, own }).map((item) => item.name);
    expect(inside('src/a', false)).toEqual(['A', 'Deep']);
    expect(inside('src/a', true)).toEqual(['A']);
    expect(inside('', false)).toEqual(['A', 'Deep', 'Near']);
    expect(itemsIn(items, 'other', { path: '', own: false })).toEqual([]);
  });

  it('the other end of the links is counted by the folder beside', () => {
    const model = modelOf(stateOf([box('app', [
      reg('A', ['B', 'C', 'In'], { source: 'src/a/a.ts' }), reg('In', [], { source: 'src/a/in.ts' }),
      reg('B', [], { source: 'src/lib/x/b.ts' }), reg('C', [], { source: 'src/lib/y/c.ts' }),
    ])]));
    const inside = itemsIn(only(model).items, 'app', { path: 'src/a', own: false });
    expect(across(model.items, inside, 'src/a', 'needs').map((folder) => [folder.path, folder.links])).toEqual([['src/lib', 2]]);
    expect(across(model.items, inside, 'src/a', 'users')).toEqual([]);
  });
});

describe('the rows of the map', () => {
  it('a service is above what it needs, and the missing one is last', () => {
    const family = only(modelOf(stateOf([box('app', [reg('Pool'), reg('Api', ['Pool', 'Audit']), reg('Host', ['Api'])])])));
    expect(rowNames(family)).toEqual(['Host', 'Api', 'Pool', 'Audit']);
  });

  it('the order does not depend on the order of the registrations', () => {
    const registrations = [reg('Pool'), reg('Api', ['Pool']), reg('Host', ['Api']), reg('Free')];
    const order = (list: typeof registrations) => rowNames(only(modelOf(stateOf([box('app', list)]))));
    expect(order([...registrations].reverse())).toEqual(order(registrations));
  });

  it('an arc stands for all the dependencies between two folders, and twelve are drawn', () => {
    const picture = pictureOf(only(modelOf(stateOf([bigContainer('app', 200, 10)]))));
    expect(picture.rows).toHaveLength(10);
    expect(picture.links.map((link) => link.count).reduce((sum, count) => sum + count, 0)).toBe(199);
    expect(picture.drawn).toBe(10);
    const dense = Array.from({ length: 5 }, (_, from) => Array.from({ length: 10 }, (_unused, rank) =>
      reg(`N${from}x${rank}`, [0, 1, 2, 3, 4].filter((to) => to !== from).map((to) => `N${to}x${rank}`), { source: `src/area${from}/n${rank}.ts` }))).flat();
    const crowded = pictureOf(only(modelOf(stateOf([box('app', dense)]))));
    expect(crowded.links).toHaveLength(20);
    expect(crowded.drawn).toBe(12);
  });

  it('a big container draws six missing services, a small one all of them', () => {
    const asks = (count: number, services: number) => only(modelOf(stateOf([box('app', Array.from({ length: services }, (_, index) =>
      reg(`S${index}`, index < count ? [`Gone${index}`] : [], { source: `src/a${index % 5}/s.ts` })))])));
    const drawn = (family: Family) => pictureOf(family).rows.filter((row) => row.item?.state === 'missing').length;
    expect(drawn(asks(7, 50))).toBe(6);
    expect(drawn(asks(7, 10))).toBe(7);
  });

  it('a selected row counts what it asks and what it gives, each way', () => {
    const links = [{ from: 'a', to: 'b', count: 3 }, { from: 'b', to: 'a', count: 1 }, { from: 'c', to: 'a', count: 2 }, { from: 'c', to: 'b', count: 9 }];
    expect([...near(links, 'a')]).toEqual([['b', { gives: 3, asks: 1 }], ['c', { gives: 0, asks: 2 }]]);
    expect(near(links, 'z').size).toBe(0);
  });

  it('the widest arc is the one with the most dependencies, and a small map has one width', () => {
    const links = [{ from: 'a', to: 'b', count: 400 }, { from: 'b', to: 'c', count: 1 }];
    const [wide, thin] = links.map((link) => widthOf(link, links, false));
    expect(wide).toBeCloseTo(5.4);
    expect(thin).toBeGreaterThanOrEqual(0.9);
    expect(thin).toBeLessThan(wide ?? 0);
    expect(widthOf({ from: 'a', to: 'b', count: 400 }, links, true)).toBe(widthOf({ from: 'b', to: 'c', count: 1 }, links, true));
  });
});

describe('the search', () => {
  const model = modelOf(stateOf([
    bigContainer('app', 41, 5),
    box('child', [reg('UserAccountService', [], { provider: 'SqlAccounts' }), reg('Useful'), reg('Reuse')], { parent: 'app' }),
  ]));
  const label = (hit: Hit): string => (hit.kind === 'folder' ? `${hit.path}/` : hit.item.name);
  const found = (text: string, more = {}): string[] => search(model, model.families, text, { folders: true, ...more }).hits.map(label);

  it('the start of a word is before the middle of one', () => {
    expect(found('use')).toEqual(['Useful', 'UserAccountService', 'Reuse']);
  });

  it('the starts of the words, the class that answers and a folder are found', () => {
    expect(found('uas')).toEqual(['UserAccountService']);
    expect(found('sqlacc')).toEqual(['UserAccountService']);
    expect(found('area3')).toEqual(['src/area3/']);
    expect(found('area3', { folders: false })).toEqual([]);
  });

  it('forty are listed, all are counted', () => {
    const matches = search(model, model.families, 'service', { folders: true });
    expect(matches.hits).toHaveLength(40);
    expect(matches.total).toBe(42);
  });

  it('an empty text, spaces and an unknown name find nothing', () => {
    expect(found('')).toEqual([]);
    expect(found('   ')).toEqual([]);
    expect(found('zzz')).toEqual([]);
  });

  it('the service left out is not found', () => {
    expect(found('useful', { without: itemId('child', 'Useful') })).toEqual([]);
  });

  it('a long query on a long name answers at once', () => {
    expect(score(`${'a'.repeat(60)}b`, 'Aaaaaaaaaa'.repeat(12))).toBe(-1);
  });
});
