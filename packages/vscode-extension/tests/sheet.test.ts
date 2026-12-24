import { describe, expect, it } from 'vitest';
import { alertsOf } from '../src/map/errors';
import { itemId, missingId, modelOf } from '../src/map/model';
import { carried, familyAt, firstRoute, keyOf, type Route } from '../src/map/route';
import { hitsPage, homePage, problemPage, sheetOf } from '../src/map/sheet';
import type { PanelRegistration, PanelState } from '../src/panel/protocol';
import { bigContainer, box, missing, reg, stateOf } from './helpers/states';

/** What a person reads: the text without its tags. */
const textOf = (html: string): string => html.replace(/<wbr>/g, '').replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

function sheet(route: Route, state: PanelState, open: string[] = []): string {
  const model = modelOf(state);
  const family = familyAt(route, model);
  return family === undefined ? expect.fail(`no container for ${keyOf(route)}`) : sheetOf(route, family, model, new Set(open));
}
const read = (route: Route, state: PanelState, open: string[] = []): string => textOf(sheet(route, state, open));
const service = (container: string, name: string): Route => ({ page: 'service', item: itemId(container, name) });

function alerts(state: PanelState, open: string[] = [], shown?: string): string {
  const model = modelOf(state);
  return alertsOf(model.families[0], state.failures, model, new Set(open), shown);
}

const PAIR = stateOf([
  box('app', [reg('Pool', [], { provider: 'PgPool', line: 7, providerPlace: { file: '/w/src/pg.ts', start: 4 } }), reg('Audit')]),
  box('requests', [reg('Api', ['Pool'], { lifecycle: 'transient' }), reg('Host', ['Api'])], { parent: 'app', inherited: ['Pool', 'Audit'] }),
]);

describe('the details of a service', () => {
  it('say who uses it, what it needs, and from which container', () => {
    expect(read(service('requests', 'Api'), PAIR)).toContain('Class, transient in requests');
    expect(read(service('requests', 'Api'), PAIR)).toContain('Used by 1 Host Needs 1 Pool borrowed from app');
    expect(read(service('app', 'Pool'), PAIR)).toContain('Used by 1 Api in requests Needs Nothing.');
    expect(read(service('requests', 'Host'), PAIR)).toContain('Used by No service. Your code can resolve it.');
  });

  it('lead to the registration at its line, to the class by its file, and to the generated code', () => {
    const page = sheet(service('app', 'Pool'), PAIR);
    expect(textOf(page)).toContain('container.ts:7 pg.ts Generated code Path to…');
    expect(page).toContain('data-value="[&quot;/w/src/pg.ts&quot;,4,4]"');
    expect(page).toContain('data-value="[&quot;/w/src/container.ts&quot;,10,20]"');
  });

  it('a class in the file of its container is named by itself, so that no two buttons are the same', () => {
    const state = stateOf([box('app', [reg('Pool', [], { provider: 'PgPool', line: 7, providerPlace: { file: '/w/src/container.ts', start: 40 } }), reg('Other')])]);
    expect(read(service('app', 'Pool'), state)).toContain('container.ts:7 PgPool Generated code');
  });

  it('each way to register has its own words', () => {
    const facts = (more: Partial<PanelRegistration>, needs: string[] = []): string =>
      /<p class="facts">(.*?)<\/p>/.exec(sheet(service('app', 'It'), stateOf([box('app', [reg('It', needs, more), reg('Flag')])])))?.[1] ?? '';
    expect(facts({})).toBe('Class, singleton in app');
    expect(facts({ provider: 'Sql' })).toBe('Class, singleton in app, built by Sql');
    expect(facts({ kind: 'factory' })).toBe('Factory, singleton in app');
    expect(facts({ kind: 'factory', async: true })).toBe('Async factory, singleton in app');
    expect(facts({ kind: 'value' })).toBe('Value, supplied to app');
    expect(facts({ kind: 'input' })).toBe('Scope input, supplied to app');
    expect(facts({ kind: 'alias' }, ['Flag'])).toBe('Same as Flag, singleton in app');
  });

  it('the registrations of a multi token each have their class, their text and their lines', () => {
    const page = read(service('app', 'Hook'), stateOf([box('app', [
      reg('Hook', [], { multi: true, provider: 'One', line: 3, text: '{ one }' }), reg('Hook', [], { multi: true, provider: 'Two', line: 4, text: '{ two }' }),
    ])]));
    expect(page).toContain('2 registrations, singleton in app');
    expect(page).toContain('One container.ts:3 Generated code 3 { one } Two container.ts:4 Generated code 4 { two }');
  });

  it('the text of a registration keeps its own indent only, with the lines of its file', () => {
    const page = sheet(service('app', 'A'), stateOf([box('app', [reg('A', [], { line: 9, text: '{\n      token: A,\n        deep: 1,\n    }' })])]));
    expect([...page.matchAll(/<span class="cl"><i>(\d+)<\/i>(.*?)<\/span>/g)].map(([, line, text]) => `${line}|${text}`)).toEqual(['9|{', '10|  token: A,', '11|    deep: 1,', '12|}']);
  });

  it('a service that hides the one of its parent says who keeps the other', () => {
    const overriding = (users: string[]) => stateOf([
      box('app', [reg('Pool'), ...users.map((name) => reg(name, ['Pool']))]),
      box('requests', [reg('Pool')], { parent: 'app', inherited: ['Pool'] }),
    ]);
    const words = (users: string[]): string => read(service('requests', 'Pool'), overriding(users));
    expect(words([])).toContain('Overrides Pool from app. Used by');
    expect(words(['Job'])).toContain('Overrides Pool from app. Job keeps the one from app.');
    expect(words(['Job', 'Mail'])).toContain('Overrides Pool from app. 2 services keep the one from app.');
    expect(read(service('app', 'Pool'), overriding([]))).not.toContain('Overrides');
  });

  it('name an optional dependency nobody registers, and a parent out of the project', () => {
    const state = stateOf([box('app', [reg('A', ['Maybe', 'Far'], { optional: ['Maybe'] })], { inherited: ['Far'] })]);
    expect(read(service('app', 'A'), state)).toContain('Needs 1 Far from a parent Maybe: optional, not registered.');
    expect(read({ page: 'service', item: missingId('app\n^', 'Far') }, state)).toContain('A parent container provides it. This project does not declare that container.');
  });

  it('sixty neighbours are listed, the sixty-first is behind a fold that stays open', () => {
    const hub = (count: number) => stateOf([box('app', [reg('Hub'), ...Array.from({ length: count }, (_, index) => reg(`U${index}`, ['Hub']))])]);
    expect(sheet(service('app', 'Hub'), hub(60))).not.toContain('<details');
    const more = sheet(service('app', 'Hub'), hub(61));
    expect(textOf(more)).toContain('1 more');
    expect(more).not.toContain(' open>');
    expect(sheet(service('app', 'Hub'), hub(61), ['users'])).toContain('data-fold="users" open>');
  });
});

describe('the errors in the details', () => {
  const LOST = stateOf([box('app', [reg('A', ['Audit']), reg('B', ['Audit']), reg('C')], { diagnostics: [missing('Audit', 'A'), missing('Audit', 'B')] })]);

  it('a missing service has the words of the analyzer, its fix, its guide and who needs it', () => {
    const page = sheet({ page: 'service', item: missingId('app', 'Audit') }, LOST);
    expect(textOf(page)).toContain('No registration in app');
    expect(textOf(page)).toContain("Missing injection: 'Audit' required by 'A' is not registered in this builder nor its parents/extends");
    expect(textOf(page)).toContain("Fix: Register 'Audit' in the same container as 'A'");
    expect(textOf(page)).toContain('One registration clears all 2 errors.');
    expect(textOf(page)).toContain('Used by 2 A B Needs Unknown until it is registered.');
    expect(textOf(page)).toContain('container.ts:3');
    expect(page).toContain('href="https://djodjonx.github.io/neosyringe/api/errors#neo-missing-provider"');
  });

  it('a service that needs the missing one shows the error, its neighbour does not', () => {
    expect(read(service('app', 'A'), LOST)).toContain('Fix:');
    expect(read(service('app', 'C'), LOST)).not.toContain('Fix:');
  });

  it('a refused registration shows its own error and its cycle, up to its last character', () => {
    const at = (start: number) => missing('x', 'y', { code: 'NEO_CYCLE', message: 'a cycle', hint: undefined, token: undefined, chain: ['A', 'B', 'A'], place: { file: '/w/src/container.ts', start, end: start } });
    const state = (start: number) => stateOf([box('app', [reg('A')], { diagnostics: [at(start)] })]);
    expect(read(service('app', 'A'), state(10))).toContain('a cycle A → B → A');
    expect(read(service('app', 'A'), state(19))).toContain('a cycle');
    expect(read(service('app', 'A'), state(20))).not.toContain('a cycle');
    expect(read(service('app', 'A'), state(9))).not.toContain('a cycle');
  });

  it('there is no way to the generated code while the build stops', () => {
    expect(read(service('app', 'C'), LOST)).toContain('No generated code while the build stops');
    expect(sheet(service('app', 'C'), LOST)).not.toContain('data-act="generated"');
    expect(sheet(service('app', 'Audit'), PAIR)).toContain('data-act="generated"');
  });

  it('an error of no service has a page of its own', () => {
    const state = stateOf([box('app', [reg('A')], { diagnostics: [missing('x', 'y', { code: 'NEO_CYCLE', message: 'careful', token: undefined, place: { file: '/w/other.ts', start: 1, end: 2 } })] })]);
    const route = firstRoute(modelOf(state));
    expect(route.page).toBe('cause');
    expect(read(route, state)).toMatch(/^The build stops other\.ts:3 .*careful/);
  });
});

describe('the errors above the map', () => {
  const broken = (count: number) => stateOf([box('app', Array.from({ length: count }, (_, index) => reg(`S${index}`, [`No${index}`])), { diagnostics: Array.from({ length: count }, (_, index) => missing(`No${index}`, `S${index}`)) })]);

  it('three causes are three lines, a fourth is behind a fold, and what was open stays open', () => {
    expect(alerts(broken(3)).match(/class="cause/g)).toHaveLength(3);
    expect(alerts(broken(3))).not.toContain('<details');
    expect(textOf(alerts(broken(4)))).toContain('1 other error');
    expect(textOf(alerts(broken(5)))).toContain('2 other errors');
    expect(alerts(broken(4))).not.toContain(' open>');
    expect(alerts(broken(4), ['causes'])).toContain('data-fold="causes" open>');
    expect(alerts(broken(0))).toBe('');
  });

  it('a missing service is one line whatever the number of its users, and says how many', () => {
    const users = (count: number) => Array.from({ length: count }, (_, index) => `S${index}`);
    const state = (count: number) => stateOf([box('app', users(count).map((name) => reg(name, ['Audit'])), { diagnostics: users(count).map((name) => missing('Audit', name)) })]);
    expect(textOf(alerts(state(55)))).toBe('Audit is not registered. 55 services need it. Show');
    expect(textOf(alerts(state(1)))).toBe('Audit is not registered. 1 service needs it. Show');
  });

  it('the cause the details show has no button to itself', () => {
    expect(alerts(broken(2)).match(/data-act="cause"/g)).toHaveLength(2);
    expect(alerts(broken(2), [], missingId('app', 'No0')).match(/data-act="cause"/g)).toHaveLength(1);
  });

  it('a warning is behind a fold, and is no error', () => {
    const page = alerts(stateOf([box('app', [reg('A')], { diagnostics: [missing('x', 'y', { severity: 'warning', code: 'NEO_CYCLE', message: 'careful' })] })]));
    expect(textOf(page)).toContain('1 warning careful');
    expect(page).not.toContain('class="cause error');
  });

  it('a project that could not be read is named: one shows its error, two are closed', () => {
    const failure = (name: string) => ({ tsconfig: `/w/${name}`, name, error: 'must be assigned' });
    const one = alerts({ ...PAIR, failures: [failure('b/tsconfig.json')] });
    expect(textOf(one)).toBe('b/tsconfig.json could not be read must be assigned');
    expect(one).toContain(' open>');
    expect(alerts({ ...PAIR, failures: [failure('b'), failure('c')] })).not.toContain(' open>');
  });
});

describe('the other pages', () => {
  it('with nothing selected: the most used services, and the ones nobody asks for', () => {
    expect(read({ page: 'map', family: 'app' }, PAIR)).toBe('requests, app 4 services. Select one to see its links. Most used Api 1 user Pool 1 user 2 services that no service asks for');
    expect(read({ page: 'unused', family: 'app' }, PAIR)).toContain('Services that no service asks for');
  });

  it('a path is the shortest one, and says when it goes the other way or nowhere', () => {
    const state = stateOf([box('app', [reg('A', ['B', 'B2']), reg('B', ['C']), reg('B2', ['C']), reg('C', ['D']), reg('D'), reg('Alone')])]);
    const go = (from: string, to: string) => read({ page: 'path', from: itemId('app', from), to: itemId('app', to) }, state);
    expect(go('A', 'B')).toContain('A needs B directly');
    expect(go('A', 'B')).toContain('The only chain of this length. Back to A');
    expect(go('A', 'C')).toContain('A needs C through 1 service');
    expect(go('A', 'C')).toContain('One of 2 chains of this length.');
    expect(go('D', 'C')).toContain('C needs D directly');
    expect(go('D', 'C')).toContain('The link goes this way, not from D.');
    expect(go('A', 'Alone')).toContain('A and Alone are not linked');
  });

  it('several containers with no link are a list, by project, with their errors', () => {
    const shop = box('Shop', [reg('A', ['No'])], { id: 'shop', variable: 'shop', diagnostics: [missing('No', 'A')] });
    const jobs = [box('jobs', [reg('B')]), box('scope', [reg('C')], { parent: 'jobs' })];
    const state = stateOf([shop, ...jobs]);
    expect(firstRoute(modelOf(state))).toEqual({ page: 'home' });
    expect(textOf(homePage(modelOf(state), false))).toBe('3 containers shop Shop, 1 error, 1 service jobs with scope, 2 services');
    const two = { projects: [...state.projects, ...stateOf([box('other', [])], { name: 'admin' }).projects], failures: [] };
    expect(textOf(homePage(modelOf(two), false))).toMatch(/^4 containers shop shop Shop.* admin other 0 services$/);
  });

  it('nothing to show says what a container looks like, unless a project could not be read', () => {
    const none = modelOf({ projects: [] });
    expect(textOf(homePage(none, false))).toContain('No container in this workspace');
    expect(homePage(none, false)).toContain('defineBuilderConfig');
    expect(textOf(homePage(none, true))).toBe('No container to show The analysis could not read the project. Its error is above. Analyse again');
    expect(textOf(problemPage({ projects: [], failures: [], problem: 'Analysis worker exited (1)' }))).toBe('The analysis stopped Analysis worker exited (1) Analyse again');
  });

  it('the services found with no map on the screen: sixty, then a count', () => {
    const page = (count: number): string => {
      const model = modelOf(stateOf([bigContainer('app', count, 5)]));
      return textOf(hitsPage(model.families[0]?.items ?? [], model));
    };
    expect(page(60)).toMatch(/^60 services Service0 in app/);
    expect(page(60)).not.toContain('Type more letters');
    expect(page(61)).toContain('1 more. Type more letters.');
  });

  it('a text of the project is never markup, and no page sets a style: the policy refuses it', () => {
    const name = 'A"><script>';
    const state = stateOf([box('<b>app</b>', [reg(name, ['<i>No'], { text: '<img>', provider: '<u>P' })], { variable: '<s>app', diagnostics: [missing('<i>No', name)] })]);
    const pages = [
      sheet(service('<b>app</b>', name), state), sheet({ page: 'service', item: missingId('<b>app</b>', '<i>No') }, state), sheet({ page: 'map', family: '<b>app</b>' }, state),
      alerts({ ...state, failures: [{ tsconfig: 'x', name: '<b>x', error: '<img>' }] }), homePage(modelOf(state), false), problemPage({ ...state, problem: '<img>' }),
    ];
    for (const page of pages) {
      expect(page).toContain('&lt;');
      expect(page).not.toMatch(/<script|<img|<u>|<b>app|<s>app|<b>x|<i>No|\sstyle=/);
    }
  });
});

describe('a page after a new analysis', () => {
  const before = modelOf(stateOf([box('app', [reg('A', ['Audit']), reg('B')], { diagnostics: [missing('Audit', 'A')] })]));
  const registered = modelOf(stateOf([box('app', [reg('A', ['Audit']), reg('Audit')])]));

  it('the panel opens on what stops the build, else on the map', () => {
    expect(firstRoute(before)).toEqual({ page: 'service', item: missingId('app', 'Audit') });
    expect(firstRoute(registered)).toEqual({ page: 'map', family: 'app' });
    expect(firstRoute(modelOf({ projects: [] }))).toEqual({ page: 'home' });
  });

  it('a missing service that is registered gives its page, and the other way round', () => {
    const missingPage: Route = { page: 'service', item: missingId('app', 'Audit') };
    expect(carried(missingPage, before)).toEqual(missingPage);
    expect(carried(missingPage, registered)).toEqual(service('app', 'Audit'));
    expect(carried(service('app', 'Audit'), before)).toEqual(missingPage);
  });

  it('what is gone has no page', () => {
    expect(carried(service('app', 'A'), registered)).toEqual(service('app', 'A'));
    expect(carried(service('app', 'B'), registered)).toBeUndefined();
    expect(carried({ page: 'path', from: itemId('app', 'A'), to: itemId('app', 'B') }, registered)).toBeUndefined();
    expect(carried({ page: 'map', family: 'other' }, registered)).toBeUndefined();
    expect(carried({ page: 'unused', family: 'other' }, registered)).toBeUndefined();
  });

  it('an error that is corrected gives the map of its container', () => {
    const cycle = modelOf(stateOf([box('app', [reg('A')], { diagnostics: [missing('x', 'y', { code: 'NEO_CYCLE', token: undefined })] })]));
    const route: Route = { page: 'cause', family: 'app', cause: cycle.families[0]?.causes[0]?.id ?? '' };
    expect(carried(route, cycle)).toEqual(route);
    expect(carried(route, registered)).toEqual({ page: 'map', family: 'app' });
    expect(carried({ ...route, family: 'other' }, registered)).toBeUndefined();
  });

  it('the list of containers becomes the map when one is left, and a map follows its new parent', () => {
    expect(carried({ page: 'home' }, registered)).toEqual({ page: 'map', family: 'app' });
    const grown = modelOf(stateOf([box('app', [reg('A')], { parent: 'root' }), box('root', [reg('Z')])]));
    expect(carried({ page: 'map', family: 'app' }, grown)).toEqual({ page: 'map', family: 'root' });
    expect(carried({ page: 'home' }, modelOf(stateOf([box('a', []), box('b', [])])))).toEqual({ page: 'home' });
  });

  it('two visits of one page have one key, two pages have two', () => {
    expect(keyOf(service('a', 'x'))).toBe(keyOf(service('a', 'x')));
    expect(keyOf({ page: 'path', from: 'a', to: 'b' })).not.toBe(keyOf({ page: 'path', from: 'b', to: 'a' }));
    expect(keyOf({ page: 'map', family: 'a' })).not.toBe(keyOf({ page: 'unused', family: 'a' }));
  });
});
