import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { analyseProject } from '../src/analysis';
import { onLine, targetAt } from '../src/panel/locate';
import { nameOfToken, type PanelProject, type PanelTarget } from '../src/panel/protocol';
import { KINDS, POOL, projectOf, removeProjects } from './helpers/projects';

let project: ReturnType<typeof projectOf>;
let projects: PanelProject[] = [];

beforeAll(() => {
  project = projectOf({ 'app.ts': KINDS, 'db/pool.ts': POOL, 'none.ts': 'export const nothing = 1;\n' });
  const result = analyseProject(project.tsconfig, project.root);
  if ('error' in result) return expect.fail(result.error);
  projects = [{ tsconfig: result.tsconfig, name: result.projectName, containers: result.containers, diagnostics: result.diagnostics }];
}, 20_000);

afterAll(removeProjects);

/** `container/service` as a person names them. */
function label(target: PanelTarget | undefined): string {
  if (target === undefined) return 'nothing';
  const container = projects[0]?.containers.find((candidate) => candidate.id === target.container)?.name ?? '?';
  return target.registration === undefined ? container : `${container}/${nameOfToken(target.registration)}`;
}

const at = (text: string, from = 0): string => label(targetAt(projects, project.file('app.ts'), KINDS.indexOf(text, from)));

describe('what the panel opens on, from the cursor', () => {
  it('a registration, from its first character to its last', () => {
    const text = '{ token: Pool }';
    const start = KINDS.indexOf(text);
    const find = (offset: number) => label(targetAt(projects, project.file('app.ts'), offset));
    expect(find(start)).toBe('App/Pool');
    expect(find(start + text.length)).toBe('App/Pool');
    expect(find(start - 1)).toBe('App');
    expect(find(start + text.length + 1)).toBe('App');
  });

  it('a registration of a partial, in the container that extends it', () => {
    expect(at('provider: ConsoleLogger')).toBe('App/ILogger');
  });

  it('the second registration of a multi token', () => {
    const target = targetAt(projects, project.file('app.ts'), KINDS.indexOf('provider: PluginB'));
    expect(target?.registration?.endsWith('#1')).toBe(true);
  });

  it('the container, when the cursor is on its call and on no service', () => {
    expect(at('defineBuilderConfig({ useContainer')).toBe('requests');
  });

  it('the service whose class holds the cursor', () => {
    expect(at('constructor(public readonly api')).toBe('requests/Host');
    expect(label(targetAt(projects, project.file('db/pool.ts'), 0))).toBe('App/Pool');
    expect(label(targetAt(projects, project.file('db/pool.ts'), POOL.length))).toBe('App/Pool');
  });

  it('the container of the file, else its first service, when the cursor is on neither', () => {
    expect(at('import {')).toBe('App');
    expect(label(targetAt(projects, project.file('app.ts')))).toBe('App');
    expect(label(targetAt(projects, project.file('db/pool.ts')))).toBe('App/Pool');
  });

  it('nothing, for a file with no service and with no analysis', () => {
    expect(label(targetAt(projects, project.file('none.ts'), 0))).toBe('nothing');
    expect(targetAt([], project.file('app.ts'), 0)).toBeUndefined();
  });

  it('a path with backslashes is the same file', () => {
    expect(label(targetAt(projects, project.file('db/pool.ts').replaceAll('/', '\\'), 0))).toBe('App/Pool');
  });
});

it('a cursor on the edge of a line is on what the line holds', () => {
  const text = 'a\n  { b },\n\t\n  c;\r\n';
  const at = (offset: number): string => text.slice(onLine(text, offset));
  expect(at(2)).toMatch(/^\{ b/);
  expect(at(4)).toMatch(/^\{ b/);
  expect(at(6)).toMatch(/^b \}/);
  expect(at(9)).toMatch(/^,/);
  expect(at(10)).toMatch(/^,/);
  expect(onLine(text, 11)).toBe(11);
  expect(at(17)).toMatch(/^;/);
  expect(onLine(text, text.length)).toBe(text.length);
  expect(onLine('', 0)).toBe(0);
});
