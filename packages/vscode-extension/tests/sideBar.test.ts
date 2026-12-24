import { describe, expect, it } from 'vitest';
import { itemId, modelOf } from '../src/map/model';
import { accessorsOf, callsOf, inFile, nameOf, serviceOf } from '../src/panel/accessors';
import { distinct } from '../src/panel/distinct';
import type { PanelContainer, PanelProject, PanelState } from '../src/panel/protocol';
import { lensOf, statusOf } from '../src/summary';
import { treeOf, type TreeNode } from '../src/tree';
import { bigContainer, box, missing, reg, stateOf } from './helpers/states';

const tree = (state: PanelState | undefined): TreeNode[] => treeOf(state, modelOf(state ?? { projects: [] }));
const lines = (nodes: readonly TreeNode[], depth = 0): string[] => nodes.flatMap((node) => [`${'  '.repeat(depth)}${node.label} (${node.note})${node.bad ? ' !' : ''}`, ...lines(node.children, depth + 1)]);
const status = (state: PanelState | undefined) => statusOf(state, modelOf(state ?? { projects: [] }));

describe('the tree beside the editor', () => {
  it('forty services are under their container, forty-one are in their folders', () => {
    expect(tree(stateOf([bigContainer('app', 40, 5)]))[0]?.children).toHaveLength(40);
    const [app] = tree(stateOf([bigContainer('app', 41, 5)]));
    expect(app?.children.map(({ label, note }) => `${label} ${note}`)).toEqual(['area0 9', 'area1 8', 'area2 8', 'area3 8', 'area4 8']);
    expect(app?.children.flatMap(({ children }) => children)).toHaveLength(41);
    expect(app?.children[0]?.children[0]?.parent).toBe(app?.children[0]);
  });

  it('a missing service is first, and what it stops is marked', () => {
    const state = stateOf([box('App', [reg('A', ['Lost']), reg('B')], { id: 'app', variable: 'app', diagnostics: [missing('Lost', 'A')] })]);
    expect(lines(tree(state))).toEqual(['app (App, 1 error) !', '  Lost (not registered) !', '  A () !', '  B ()']);
  });

  it('the project is named when there are several, and a project that failed is a line', () => {
    const one = stateOf([box('app', [reg('A')])]);
    expect(lines(tree(one))[0]).toBe('app (1)');
    const two: PanelState = { projects: [...one.projects, ...stateOf([box('jobs', [])], { name: 'admin' }).projects], failures: [{ tsconfig: '/w/b.json', name: 'b.json', error: 'no input' }] };
    expect(lines(tree(two))).toEqual(['b.json (could not be read) !', 'app (shop, 1)', '  A ()', 'jobs (admin, 0)']);
  });

  it('a line leads to its service, a folder leads nowhere, and there is nothing before the first answer', () => {
    const [app] = tree(stateOf([bigContainer('app', 41, 5)]));
    expect(app?.target).toEqual({ container: 'app' });
    expect(app?.children[0]?.target).toBeUndefined();
    expect(app?.children[0]?.children[0]?.target).toEqual({ container: 'app', registration: 'Service0' });
    expect(tree(undefined)).toEqual([]);
  });

  it('every line has an id of its own', () => {
    const all = (nodes: readonly TreeNode[]): string[] => nodes.flatMap((node) => [node.id, ...all(node.children)]);
    // The same folders in both containers, and a token with the name of a folder.
    const token = reg('src/area1', [], { source: 'src/area1/x.ts' });
    const ids = all(tree(stateOf([{ ...bigContainer('app', 100, 5), registrations: [...bigContainer('app', 100, 5).registrations, token] }, bigContainer('jobs', 100, 5)])));
    expect(ids).toHaveLength(2 * (1 + 5 + 100) + 1);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('the status bar', () => {
  it('counts the errors, else the projects not read, else the containers', () => {
    const good = stateOf([box('a', []), box('b', [])]);
    const failures = [{ tsconfig: 'x', name: 'x', error: 'e' }];
    expect(status(good)).toEqual({ text: 'NeoSyringe: 2 containers', bad: false });
    expect(status({ ...good, failures })).toEqual({ text: 'NeoSyringe: 1 project not read', bad: true });
    const broken = stateOf([box('a', [reg('A', ['No'])], { diagnostics: [missing('No', 'A')] })]);
    expect(status({ ...broken, failures })).toEqual({ text: 'NeoSyringe: 1 error', bad: true });
  });

  it('says nothing with no container, before the first answer, or when the analysis stopped', () => {
    expect(status(undefined)).toBeUndefined();
    expect(status({ projects: [], failures: [] })).toBeUndefined();
    expect(status({ ...stateOf([box('a', [])]), problem: 'exited' })).toBeUndefined();
  });

  it('a warning is no error', () => {
    expect(status(stateOf([box('a', [reg('A')], { diagnostics: [missing('x', 'y', { severity: 'warning' })] })]))?.bad).toBe(false);
  });
});

it('the line above a container counts its services once per token, names its parent and its own errors', () => {
  const app = box('App', [reg('Hook', [], { multi: true }), reg('Hook', [], { multi: true, provider: 'Two' })], { id: 'app', variable: 'app' });
  const child = box('child', [reg('A', ['No']), reg('B')], { parent: 'app', diagnostics: [missing('No', 'A')] });
  const model = modelOf(stateOf([app, child]));
  expect(lensOf(app, model)).toBe('1 service');
  expect(lensOf(child, model)).toBe('2 services, child of app, 1 error');
});

describe('a container two projects read', () => {
  const project = (name: string, containers: PanelContainer[]): PanelProject => ({ tsconfig: `/w/${name}`, name, containers, diagnostics: [] });
  const at = (id: string, file: string, start: number, parent?: string) => box(id, [], { place: { file, start, end: start + 1 }, ...(parent === undefined ? {} : { parent }) });
  const shown = (projects: PanelProject[]) => distinct(projects).map(({ name, containers }) => [name, containers.map(({ id }) => id)]);

  it('is shown once, from the first project, whatever the slashes of its path', () => {
    expect(shown([project('main', [at('a', 'C:\\w\\a.ts', 1)]), project('test', [at('a2', 'C:/w/a.ts', 1)])])).toEqual([['main', ['a']]]);
  });

  it('is shown from the project that knows more of its family', () => {
    expect(shown([project('main', [at('a', '/w/a.ts', 1)]), project('test', [at('a2', '/w/a.ts', 1), at('child', '/w/t.ts', 1, 'a2')])])).toEqual([['test', ['a2', 'child']]]);
  });

  it('two containers of one file are two containers, and parents in a cycle end', () => {
    expect(shown([project('main', [at('a', '/w/a.ts', 1), at('b', '/w/a.ts', 9)])])).toEqual([['main', ['a', 'b']]]);
    expect(shown([project('main', [at('a', '/w/a.ts', 1, 'b'), at('b', '/w/a.ts', 9, 'a')])])[0]?.[1]).toHaveLength(2);
    expect(shown([])).toEqual([]);
  });
});

describe('the methods of a generated file', () => {
  const method = (name: string, token: string, body = 'new X()'): string => `  private ${name}() {\n    const value = ${body};\n    this.notifyResolve(${token}, value);\n    return value;\n  }\n`;
  const text = `class NeoContainer_app {\n${method('$a', '"Logger_29e5e50f"')}${method('$b', 'Pool', 'new Pool(this.$a())')}}\nclass NeoContainer_jobs {\n${method('$a', 'Queue')}  run() {\n    this.$a();\n    this.$z();\n  }\n}\n`;
  const accessors = accessorsOf(text);

  it('each one has its container and its token', () => {
    expect(accessors.map((accessor) => [accessor.container, accessor.method, nameOf(accessor)])).toEqual([[0, '$a', 'Logger'], [0, '$b', 'Pool'], [1, '$a', 'Queue']]);
    expect(accessors.map(({ at }) => text.slice(at, at + 'private $'.length))).toEqual(Array.from({ length: 3 }, () => 'private $'));
    expect(accessorsOf('')).toEqual([]);
  });

  it('a call leads to the method of its own container, and a call of anything else leads nowhere', () => {
    const calls = callsOf(text, accessors);
    expect(calls.map(({ to }) => nameOf(to))).toEqual(['Logger', 'Queue']);
    expect(calls.map(({ start, end }) => text.slice(start, end))).toEqual(['$a()', '$a()']);
  });

  it('a method gives the service of its container, in the order of the file', () => {
    const containers = inFile([
      box('jobs', [reg('Queue')], { place: { file: 'C:\\w\\c.ts', start: 50, end: 60 } }), box('elsewhere', [], { place: { file: 'C:/w/d.ts', start: 0, end: 1 } }),
      box('app', [reg('Logger', [], { token: 'Logger_29e5e50f', tokenKind: 'interface' }), reg('Pool', [], { token: 'Pool_1' })], { place: { file: 'C:/w/c.ts', start: 5, end: 9 } }),
    ], 'C:\\w\\c.ts');
    expect(containers.map(({ id }) => id)).toEqual(['app', 'jobs']);
    expect(accessors.map((accessor) => serviceOf(accessor, containers))).toEqual([{ container: 'app', registration: 'Logger_29e5e50f' }, { container: 'app', registration: 'Pool_1' }, { container: 'jobs', registration: 'Queue' }]);
    expect(serviceOf({ container: 2, method: '$a', at: 0, token: 'Pool' }, containers)).toBeUndefined();
  });
});

it('an item of the tree and the map have one id', () => {
  const state = stateOf([box('app', [reg('A')])]);
  expect(tree(state)[0]?.children[0]?.id).toBe(itemId('app', 'A'));
});
