import { describe, expect, it } from 'vitest';
import { chain, errorsOf, itemId, missingId, modelOf, nobodyAsks, reach, type Family, type Model } from '../src/map/model';
import { queryOf, score, search } from '../src/map/search';
import { bigContainer, box, missing, reg, stateOf } from './helpers/states';

function only(model: Model): Family {
  const [family, ...others] = model.families;
  if (family === undefined || others.length > 0) return expect.fail(`${model.families.length} families`);
  return family;
}

const names = (model: Model, ids: Iterable<string> | undefined): string[] => [...(ids ?? [])].map((id) => model.items.get(id)?.name ?? id);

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

  it('the registrations of a multi token are one box, and each of their ids leads to it', () => {
    const plugin = (provider: string) => reg('Plugin', [], { multi: true, provider });
    const model = modelOf(stateOf([box('app', [reg('Router', ['Plugin']), plugin('One'), plugin('Two')])]));
    const item = model.items.get(itemId('app', 'Plugin'));
    expect(only(model).items).toHaveLength(2);
    expect(item?.registrations.map(([, { provider }]) => provider)).toEqual(['One', 'Two']);
    expect(item?.registrations.map(([id]) => model.items.get(itemId('app', id)))).toEqual([item, item]);
    expect(model.items.get(itemId('app', 'Router'))?.needs).toEqual([item?.id]);
  });

  it('a container has the name of its variable, and keeps its own beside it', () => {
    const bands = only(modelOf(stateOf([box('App', [], { id: 'a', variable: 'app' }), box('Bare', [], { id: 'b', parent: 'a' })]))).bands;
    expect(bands.map(({ name, title }) => [name, title])).toEqual([['Bare', undefined], ['app', 'App']]);
  });

  it('the services nobody asks for leave out the missing ones and the ones of a parent', () => {
    const family = only(modelOf(stateOf([box('app', [reg('Host', ['Api', 'Lost']), reg('Api'), reg('Alone')])])));
    expect(nobodyAsks(family).map(({ name }) => name)).toEqual(['Host', 'Alone']);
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
    expect(errorsOf(family)).toHaveLength(2);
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

describe('the search', () => {
  const model = modelOf(stateOf([
    bigContainer('app', 41, 5),
    box('child', [reg('UserAccountService', [], { provider: 'SqlAccounts' }), reg('Useful'), reg('Reuse')], { parent: 'app' }),
  ]));
  const found = (text: string, families = model.families): string[] => search(families, queryOf(text)).map((item) => item.name);

  it('the start of a word is before the middle of one', () => {
    expect(found('use')).toEqual(['Useful', 'UserAccountService', 'Reuse']);
  });

  it('the starts of the words and the class that answers are found, whatever the case and the spaces', () => {
    expect(found('uas')).toEqual(['UserAccountService']);
    expect(found('sqlacc')).toEqual(['UserAccountService']);
    expect(found(' User  Acc ')).toEqual(['UserAccountService']);
  });

  it('a folder gives all its services in a big container, and none in a small one', () => {
    expect(found('area3').sort()).toEqual([3, 8, 13, 18, 23, 28, 33, 38].map((index) => `Service${index}`).sort());
    expect(found('src/area3')).toHaveLength(8);
    expect(found('area3', modelOf(stateOf([bigContainer('app', 40, 5)])).families)).toEqual([]);
  });

  it('every service found is given, not only the first ones', () => {
    expect(found('service')).toHaveLength(42);
  });

  it('an empty text, spaces and an unknown name find nothing', () => {
    for (const text of ['', '   ', 'zzz']) expect(found(text)).toEqual([]);
  });

  it('a long query on a long name answers at once', () => {
    expect(score(`${'a'.repeat(60)}b`, 'Aaaaaaaaaa'.repeat(12))).toBe(-1);
  });
});
