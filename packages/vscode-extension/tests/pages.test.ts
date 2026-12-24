import { describe, expect, it } from 'vitest';
import { itemId, missingId, modelOf } from '../src/map/model';
import { crumbsOf, pageOf, problemPage, type Context } from '../src/map/pages';
import { carried, firstRoute, keyOf, type Route } from '../src/map/route';
import type { PanelState } from '../src/panel/protocol';
import { bigContainer, box, missing, reg, stateOf } from './helpers/states';

const contextOf = (state: PanelState, open: string[] = []): Context => ({ model: modelOf(state), failures: state.failures, open: new Set(open) });

/** What a person reads: the text without its tags. */
const textOf = (html: string): string => html.replace(/<wbr>/g, '').replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const read = (route: Route, state: PanelState, open: string[] = []): string => textOf(pageOf(route, contextOf(state, open)));
const mapPage = (state: PanelState, open: string[] = []): string => pageOf(firstRoute(modelOf(state)), contextOf(state, open));
const service = (container: string, name: string): Route => ({ page: 'service', item: itemId(container, name) });

const PAIR = stateOf([
  box('app', [reg('Pool', [], { provider: 'PgPool', providerPlace: { file: '/w/src/pg.ts', start: 4 } }), reg('Audit')]),
  box('requests', [reg('Api', ['Pool'], { lifecycle: 'transient' }), reg('Host', ['Api'])], { parent: 'app', inherited: ['Pool', 'Audit'] }),
]);

describe('the map', () => {
  it('names each container, what it borrows, and which services are borrowed', () => {
    const page = textOf(mapPage(PAIR));
    expect(page).toContain('requests 2 services, borrows 1 from app');
    expect(page).toContain('app 2 services');
    expect(page.match(/borrowed/g)).toHaveLength(1);
  });

  it('a row says its links to a screen reader', () => {
    expect(mapPage(PAIR)).toContain('aria-label="Pool, borrowed, used by 1 service, needs 0 services"');
  });

  it('two registrations of a multi token have two names', () => {
    const page = textOf(mapPage(stateOf([box('app', [reg('Hook', [], { multi: true }), reg('Hook', [], { multi: true, provider: 'Audit' })])])));
    expect(page).toContain('Hook (Hook)');
    expect(page).toContain('Hook (Audit)');
  });

  it('a big container starts with the most used and shows folders', () => {
    const page = textOf(mapPage(stateOf([bigContainer('app', 200, 10)])));
    expect(page).toContain('Most used');
    expect(page).toContain('1 service that no service asks for');
    expect(page).toContain('src/area9 20');
    expect(textOf(mapPage(PAIR))).not.toContain('Most used');
  });

  it('a container with no registration says so', () => {
    expect(textOf(mapPage(stateOf([box('app', [])])))).toBe('app registers nothing yet.');
  });

  it('a text of the project is never markup', () => {
    const page = mapPage(stateOf([box('<b>app</b>', [reg('A"><script>', [], { text: '<img>' })])]));
    expect(page).not.toMatch(/<script|<b>app/);
    const card = pageOf({ page: 'service', item: itemId('<b>app</b>', 'A"><script>') }, contextOf(stateOf([box('<b>app</b>', [reg('A"><script>', [], { text: '<img>' })])])));
    expect(page).toContain('&lt;b&gt;app');
    expect(card).toContain('&lt;img&gt;');
    expect(card).not.toMatch(/<script|<img/);
  });

  it('no page sets a style in the markup: the policy of the page refuses it', () => {
    const state = stateOf([bigContainer('app', 60, 6)]);
    const routes: Route[] = [firstRoute(modelOf(state)), service('app', 'Service3'), { page: 'folder', band: 'app', path: 'src/area1', own: false }, { page: 'unused', family: 'app' }];
    for (const route of routes) {
      const page = pageOf(route, contextOf(state));
      expect(page).toContain('<button');
      expect(page).not.toMatch(/\sstyle=/);
    }
  });
});

describe('the errors', () => {
  const users = Array.from({ length: 55 }, (_, index) => `S${index}`);

  it('one missing service is one block, in the words of the analyzer, with its fix', () => {
    const state = stateOf([box('app', users.map((name) => reg(name, ['Audit'])), { diagnostics: users.map((name) => missing('Audit', name)) })]);
    const page = textOf(mapPage(state));
    expect(page).toContain('Audit is not registered The build stops.');
    expect(page).toContain("Missing injection: 'Audit' required by 'S0' is not registered in this builder nor its parents/extends");
    expect(page).toContain('54 other errors with the same cause.');
    expect(page).toContain("Register 'Audit' in the same container as 'S0', in a parent container (useContainer) or in an extended partial.");
    expect(page).toContain('Go to container.ts, line 3 Go to app Show the 55 services that ask for it NEO_MISSING_PROVIDER');
    expect(mapPage(state)).toContain('href="https://djodjonx.github.io/neosyringe/api/errors#neo-missing-provider"');
  });

  it('five causes are three lines and a fold, and what was open stays open', () => {
    const names = ['A', 'B', 'C', 'D', 'E'];
    const state = stateOf([box('app', names.map((name) => reg(name, [`No${name}`])), { diagnostics: names.map((name) => missing(`No${name}`, name)) })]);
    expect(textOf(mapPage(state))).toContain('5 services are not registered. The build stops.');
    expect(textOf(mapPage(state))).toContain('2 more');
    expect(mapPage(state)).not.toContain(' open>');
    expect(mapPage(state, ['causes']).match(/ open>/g)).toHaveLength(1);
    expect(textOf(mapPage(stateOf([box('app', names.slice(0, 3).map((name) => reg(name, [`No${name}`])), { diagnostics: names.slice(0, 3).map((name) => missing(`No${name}`, name)) })])))).not.toContain(' more');
  });

  it('a warning does not stop the build', () => {
    const page = textOf(mapPage(stateOf([box('app', [reg('A')], { diagnostics: [missing('x', 'y', { severity: 'warning', code: 'NEO_CYCLE', message: 'careful' })] })])));
    expect(page).toContain('1 warning');
    expect(page).toContain('careful');
    expect(page).not.toContain('The build stops');
  });

  it('a missing service has its page: who asks for it, and the fix', () => {
    const state = stateOf([box('app', [reg('A', ['Audit'])], { diagnostics: [missing('Audit', 'A')] })]);
    const page = read({ page: 'service', item: missingId('app', 'Audit') }, state);
    expect(page).toContain('Used by 1 in app A');
    expect(page).toContain('Audit is not registered');
    expect(page).not.toContain('Show the 1 service');
  });

  it('a project that could not be read is named, beside the others', () => {
    const state = { ...PAIR, failures: [{ tsconfig: '/w/b/tsconfig.json', name: 'b/tsconfig.json', error: 'must be assigned' }] };
    expect(textOf(mapPage(state))).toContain('b/tsconfig.json could not be read must be assigned');
    const two = [...state.failures, { tsconfig: '/w/c/tsconfig.json', name: 'c/tsconfig.json', error: 'no input' }];
    expect(read({ page: 'home' }, { projects: [], failures: two })).toContain('2 projects could not be read b/tsconfig.json');
    expect(read({ page: 'home' }, { projects: [], failures: state.failures })).toContain('must be assigned');
    expect(textOf(problemPage({ projects: [], failures: [], problem: 'Analysis worker exited (1)' }))).toContain('Analysis worker exited (1) Analyse again');
  });
});

describe('a service', () => {
  it('has its users above it, its needs below, each in its container', () => {
    const page = read(service('requests', 'Api'), PAIR);
    expect(page.indexOf('Used by 1 in requests')).toBeLessThan(page.indexOf('Made by'));
    expect(page.indexOf('Made by')).toBeLessThan(page.indexOf('Needs 1, borrowed from app'));
    expect(page).toContain('Lifetime transient, a new one each time');
  });

  it('says what makes it, and where to go', () => {
    const page = pageOf(service('app', 'Pool'), contextOf(PAIR));
    expect(textOf(page)).toContain('Made by PgPool');
    expect(textOf(page)).toContain('Go to registration Go to class Generated code Find a path to…');
    expect(page).toContain('data-value="[&quot;/w/src/pg.ts&quot;,4,4]"');
    expect(page).toContain('data-value="[&quot;/w/src/container.ts&quot;,10,20]"');
  });

  it('each way to register has its own words', () => {
    const state = stateOf([box('app', [
      reg('Url', [], { kind: 'factory', async: true }), reg('Flag', [], { kind: 'value' }), reg('Port', ['Flag'], { kind: 'alias' }), reg('Req', [], { kind: 'input' }),
    ])]);
    expect(read(service('app', 'Url'), state)).toContain('Made by a factory Lifetime singleton Ready after initialize()');
    expect(read(service('app', 'Flag'), state)).toContain('Made by a value');
    expect(read(service('app', 'Port'), state)).toContain('Same as Flag');
    expect(read(service('app', 'Req'), state)).toContain('Made by createScope() Lifetime one per scope');
  });

  it('counts what it reaches when that is more than what it asks for', () => {
    const state = stateOf([box('app', [reg('A', ['B']), reg('B', ['C']), reg('C')])]);
    expect(read(service('app', 'A'), state)).toContain('Needs 1 directly, 2 in total');
    expect(read(service('app', 'B'), state)).toMatch(/Used by 1 Needs 1 /);
    expect(read(service('app', 'A'), state)).toContain('No service of this project asks for it. It may be an entry point.');
  });

  it('names an optional dependency nobody registers, and a parent out of the project', () => {
    const state = stateOf([box('app', [reg('A', ['Maybe', 'Far'], { optional: ['Maybe'] })], { inherited: ['Far'] })]);
    const page = read(service('app', 'A'), state);
    expect(page).toContain('Maybe: optional, not registered.');
    expect(page).toContain('borrowed from a parent out of this project');
    expect(read({ page: 'service', item: missingId('app\n^', 'Far') }, state)).toContain('A parent container provides it.');
  });

  it('has the error of its own registration, and no generated code while the build stops', () => {
    const error = missing('x', 'y', { code: 'NEO_CYCLE', message: 'a cycle', token: undefined, chain: ['A', 'B', 'A'], place: { file: '/w/src/container.ts', start: 10, end: 20 } });
    const state = stateOf([box('app', [reg('A'), reg('B', [], { place: { file: '/w/src/container.ts', start: 20, end: 30 } })], { diagnostics: [error] })]);
    const page = read(service('app', 'A'), state);
    expect(page).toContain('a cycle A → B → A');
    expect(page).toContain('No generated code while the build stops.');
    expect(page).not.toContain('Generated code Find');
    expect(read(service('app', 'B'), state)).not.toContain('a cycle');
  });

  it('nine users are listed, ten of a big container are grouped by folder', () => {
    const withUsers = (count: number) => stateOf([box('app', [
      reg('Hub', [], { source: 'src/hub.ts' }),
      ...Array.from({ length: 50 }, (_, index) => reg(`U${index}`, index < count ? ['Hub'] : [], { source: `src/area${index % 2}/u.ts` })),
    ])]);
    expect(pageOf(service('app', 'Hub'), contextOf(withUsers(9)))).not.toContain('<details');
    expect(read(service('app', 'Hub'), withUsers(10))).toContain('src/area0 5');
  });
});

describe('the other pages', () => {
  const BIG = stateOf([bigContainer('app', 100, 5)]);

  it('a folder says what it asks for and what is inside', () => {
    const page = read({ page: 'folder', band: 'app', path: 'src/area1', own: false }, BIG);
    expect(page).toContain('Asked for 20 times from src/area0 20');
    expect(page).toContain('Asks 20 times for src/area2 20');
    expect(page).toContain('Inside, by number of users');
    expect(read({ page: 'folder', band: 'app', path: '', own: false }, BIG)).toContain('Inside, by number of services src/area0 20');
  });

  it('a path is the shortest one, and says when it goes the other way or nowhere', () => {
    const state = stateOf([box('app', [reg('A', ['B']), reg('B', ['C']), reg('C'), reg('Alone')])]);
    const go = (from: string, to: string) => read({ page: 'path', from: itemId('app', from), to: itemId('app', to) }, state);
    expect(go('A', 'C')).toContain('A needs C through 1 service The only chain of this length.');
    expect(go('A', 'B')).toContain('A needs B directly');
    expect(go('C', 'A')).toContain('A needs C through 1 service The link goes this way, not from C.');
    expect(go('A', 'Alone')).toContain('A and Alone are not linked');
  });

  it('several containers with no link are a list, with what is to fix', () => {
    const state = stateOf([box('shop', [reg('A', ['No'])], { diagnostics: [missing('No', 'A')] }), box('jobs', [reg('B')])]);
    expect(firstRoute(modelOf(state))).toEqual({ page: 'home' });
    expect(read({ page: 'home' }, state)).toMatch(/^2 containers shop src\/container\.ts, 1 to fix 1 jobs/);
  });

  it('nothing to show says what a container looks like', () => {
    expect(read({ page: 'home' }, { projects: [], failures: [] })).toContain('No containers found');
  });

  it('the way back is above every page', () => {
    const model = modelOf(BIG);
    expect(textOf(crumbsOf(service('app', 'Service1'), model))).toBe('app › src › area1 › Service1');
    expect(textOf(crumbsOf({ page: 'folder', band: 'app', path: 'src/area1', own: false }, model))).toBe('app › src › area1');
    expect(textOf(crumbsOf({ page: 'folder', band: 'app', path: '', own: false }, model))).toBe('app › all folders');
    expect(textOf(crumbsOf(service('requests', 'Api'), modelOf(PAIR)))).toBe('app › requests › Api');
    expect(textOf(crumbsOf({ page: 'map', family: 'app' }, model))).toBe('app');
    const deep = modelOf(stateOf([box('app', [...Array.from({ length: 41 }, (_, index) => reg(`S${index}`)), reg('Deep', [], { source: 'a/b/c/d/e.ts' })])]));
    expect(textOf(crumbsOf(service('app', 'Deep'), deep))).toBe('app › … › c › d › Deep');
  });
});

describe('a page after a new analysis', () => {
  const before = modelOf(stateOf([box('app', [reg('A', ['Audit']), reg('B')])]));
  const registered = modelOf(stateOf([box('app', [reg('A', ['Audit']), reg('Audit')])]));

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
    expect(carried({ page: 'folder', band: 'app', path: 'gone', own: false }, registered)).toBeUndefined();
  });

  it('the list of containers becomes the map when one is left, and a map keeps its selection', () => {
    expect(carried({ page: 'home' }, registered)).toEqual({ page: 'map', family: 'app' });
    expect(carried({ page: 'map', family: 'app', pick: 'x' }, registered)).toEqual({ page: 'map', family: 'app', pick: 'x' });
    const grown = modelOf(stateOf([box('app', [reg('A')], { parent: 'root' }), box('root', [reg('Z')])]));
    expect(carried({ page: 'map', family: 'app' }, grown)).toEqual({ page: 'map', family: 'root' });
  });

  it('two visits of one page have one key, two pages have two', () => {
    expect(keyOf({ page: 'map', family: 'a', pick: 'x' })).toBe(keyOf({ page: 'map', family: 'a' }));
    expect(keyOf({ page: 'path', from: 'a', to: 'b' })).not.toBe(keyOf({ page: 'path', from: 'b', to: 'a' }));
    expect(keyOf({ page: 'folder', band: 'a', path: 'p', own: true })).not.toBe(keyOf({ page: 'folder', band: 'a', path: 'p', own: false }));
  });
});
