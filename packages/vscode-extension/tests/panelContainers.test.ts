import { readFileSync, writeFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { analyseProject, type AnalysisSuccess } from '../src/analysis';
import { nameOfToken, withIds, type PanelContainer, type PanelRegistration } from '../src/panel/protocol';
import { KINDS, POOL, projectOf, removeProjects } from './helpers/projects';

afterEach(removeProjects);

function analysed(project: { root: string; tsconfig: string }): AnalysisSuccess {
  const result = analyseProject(project.tsconfig, project.root);
  if ('error' in result) return expect.fail(result.error);
  return result;
}

function containerOf(result: AnalysisSuccess, name: string): PanelContainer {
  const found = result.containers.find((container) => container.name === name);
  if (found === undefined) return expect.fail(`no container ${name}: ${result.containers.map((container) => container.name).join(', ')}`);
  return found;
}

function named(container: PanelContainer, name: string): PanelRegistration {
  const found = container.registrations.find((registration) => registration.name === name);
  if (found === undefined) return expect.fail(`no registration ${name}`);
  return found;
}

const needs = (registration: PanelRegistration): string[] => registration.needs.map(nameOfToken);

describe('the containers of a project, as the panel reads them', () => {
  it('each registration kind has its kind, its token kind and its lifecycle', () => {
    const app = containerOf(analysed(projectOf({ 'app.ts': KINDS, 'db/pool.ts': POOL })), 'App');
    expect(app.registrations.map(({ name, kind, tokenKind, lifecycle, async }) => [name, kind, tokenKind, lifecycle, async ?? false])).toEqual([
      ['ILogger', 'class', 'interface', 'singleton', false],
      ['Pool.url', 'factory', 'property', 'singleton', false],
      ['Pool', 'class', 'class', 'singleton', false],
      ['Api', 'class', 'class', 'transient', false],
      ['IFront', 'value', 'interface', 'singleton', false],
      ['Adapter', 'class', 'class', 'singleton', false],
      ['Port', 'alias', 'class', 'singleton', false],
      ['Later', 'factory', 'class', 'singleton', true],
    ]);
  }, 20_000);

  it('a registration knows its class, its file, its text and where each one is', () => {
    const project = projectOf({ 'app.ts': KINDS, 'db/pool.ts': POOL });
    const app = containerOf(analysed(project), 'App');
    const logger = named(app, 'ILogger');
    expect(logger.provider).toBe('ConsoleLogger');
    expect(logger.text).toBe('{ token: useInterface<ILogger>(), provider: ConsoleLogger }');
    expect(logger.place).toEqual({ file: project.file('app.ts'), start: KINDS.indexOf(logger.text ?? ''), end: KINDS.indexOf(logger.text ?? '') + (logger.text ?? '').length });
    const pool = named(app, 'Pool');
    expect(pool.provider).toBeUndefined();
    expect(pool.source).toBe('src/db/pool.ts');
    expect(pool.providerPlace?.file).toBe(project.file('db/pool.ts'));
    expect(POOL.slice(pool.providerPlace?.start)).toMatch(/^(export )?class Pool/);
    expect(named(app, 'Pool.url').source).toBe('src/app.ts');
    expect(needs(named(app, 'Api'))).toEqual(['Pool', 'ILogger']);
    expect(needs(named(app, 'Port'))).toEqual(['Adapter']);
  }, 20_000);

  it('a container and its registrations know their line, the first and the last one of a file included', () => {
    const source = "import { defineBuilderConfig } from '@djodjonx/neosyringe'; export class A {} export const one = defineBuilderConfig({ injections: [{ token: A }] });\nexport class B {}\n\nexport const two = defineBuilderConfig({\n  injections: [\n    { token: A },\n    { token: B },\n  ] });";
    const result = analysed(projectOf({ 'app.ts': source }));
    expect(containerOf(result, 'one')).toMatchObject({ line: 1, registrations: [{ line: 1 }] });
    expect(containerOf(result, 'two')).toMatchObject({ line: 4, registrations: [{ line: 6 }, { line: 7 }] });
  }, 20_000);

  it('a child names its parent by its id, keeps its input and lists an absent optional dependency', () => {
    const result = analysed(projectOf({ 'app.ts': KINDS, 'db/pool.ts': POOL }));
    const requests = containerOf(result, 'requests');
    expect(requests.parent).toBe(containerOf(result, 'App').id);
    expect(containerOf(result, 'App').parent).toBeUndefined();
    expect(containerOf(result, 'App').variable).toBe('app');
    expect(requests.variable).toBeUndefined();
    expect(named(requests, 'IReq').kind).toBe('input');
    expect(named(requests, 'Host').optional.map(nameOfToken)).toEqual(['Lost']);
    expect(requests.unresolved.map(nameOfToken)).toEqual(['Lost']);
    expect(requests.inherited.map(nameOfToken)).toContain('Api');
    expect(result.diagnostics).toEqual([]);
  }, 20_000);

  it('each registration of a multi token has its own id and class', () => {
    const requests = containerOf(analysed(projectOf({ 'app.ts': KINDS, 'db/pool.ts': POOL })), 'requests');
    const plugins = withIds(requests).filter(([, registration]) => registration.name === 'PluginA');
    expect(plugins.map(([, registration]) => [registration.multi, registration.provider])).toEqual([[true, undefined], [true, 'PluginB']]);
    expect(plugins[1]?.[0]).toBe(`${plugins[0]?.[0]}#1`);
    expect(needs(named(requests, 'Router'))).toEqual(['PluginA']);
  }, 20_000);

  it('the ids stay when the container is edited, and differ between two containers', () => {
    const project = projectOf({ 'app.ts': KINDS, 'db/pool.ts': POOL });
    const before = analysed(project).containers;
    writeFileSync(project.file('app.ts'), `// moved\n${KINDS.replace('  { token: Adapter },\n', '').replace('  { token: Port, useExisting: Adapter },\n', '')}`);
    const after = analysed(project).containers;
    expect(after.map((container) => container.id)).toEqual(before.map((container) => container.id));
    expect(new Set(before.map((container) => container.id)).size).toBe(2);
    expect(after[0]?.registrations).toHaveLength((before[0]?.registrations.length ?? 0) - 2);
  }, 20_000);

  it('two containers with one variable name in one file keep two ids', () => {
    const source = `import { defineBuilderConfig } from '@djodjonx/neosyringe';
export class A {}
export function one() { const c = defineBuilderConfig({ injections: [{ token: A }] }); return c; }
export function two() { const c = defineBuilderConfig({ injections: [{ token: A }] }); return c; }
`;
    const ids = analysed(projectOf({ 'app.ts': source })).containers.map((container) => container.id);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
  }, 20_000);

  it('an error keeps the words and the fix of the analyzer, in the container that owns it', () => {
    const project = projectOf({ 'app.ts': `import { defineBuilderConfig } from '@djodjonx/neosyringe';
export class Audit {}
export class Service { constructor(public readonly audit: Audit) {} }
export class Fine {}
export const broken = defineBuilderConfig({ injections: [{ token: Service }] });
export const fine = defineBuilderConfig({ injections: [{ token: Fine }] });
` });
    const result = analysed(project);
    const [error, ...others] = containerOf(result, 'broken').diagnostics;
    expect(others).toEqual([]);
    expect(error).toMatchObject({
      code: 'NEO_MISSING_PROVIDER',
      severity: 'error',
      message: "Missing injection: 'Audit' required by 'Service' is not registered in this builder nor its parents/extends",
      hint: "Register 'Audit' in the same container as 'Service', in a parent container (useContainer) or in an extended partial.",
      chain: ['Service', 'Audit'],
      line: 5,
    });
    expect(containerOf(result, 'broken').unresolved).toEqual([error?.token]);
    expect(error?.place.file).toBe(project.file('app.ts'));
    expect(readFileSync(project.file('app.ts'), 'utf8').slice(error?.place.start, error?.place.end)).toBe('token: Service');
    expect(containerOf(result, 'fine').diagnostics).toEqual([]);
    expect(result.diagnostics).toEqual([]);
  }, 20_000);

  it('an error of no container is listed once, on the project', () => {
    const result = analysed(projectOf({ 'app.ts': `import { defineBuilderConfig, definePartialConfig } from '@djodjonx/neosyringe';
export class A {}
export class B {}
export const alone = definePartialConfig({ injections: [{ token: B, useValue: new B() }] });
export const one = defineBuilderConfig({ injections: [{ token: A }] });
export const two = defineBuilderConfig({ injections: [{ token: B }] });
` }));
    const owned = result.containers.flatMap((container) => container.diagnostics);
    expect(owned.length + result.diagnostics.length).toBe(result.errors.length);
    expect(result.diagnostics.map((diagnostic) => diagnostic.message)).toEqual([expect.stringContaining('useValue cannot be used with a class token')]);
  }, 20_000);

  it('a long registration is cut at the limit, a shorter one is whole', () => {
    const value = (length: number) => `{ token: useInterface<IText>(), useValue: '${'x'.repeat(length)}', ownership: 'borrowed' }`;
    const source = (length: number) => `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
export interface IText { length: number }
export const c = defineBuilderConfig({ injections: [${value(length)}] });
`;
    const text = (length: number) => containerOf(analysed(projectOf({ 'app.ts': source(length) })), 'c').registrations[0]?.text ?? '';
    const room = 600 - value(0).length;
    expect(text(room)).toBe(value(room));
    expect(text(room + 1)).toHaveLength(601);
    expect(text(room + 1).endsWith('…')).toBe(true);
  }, 20_000);

  it('an empty container and an empty project have nothing to show', () => {
    const empty = analysed(projectOf({ 'app.ts': "import { defineBuilderConfig } from '@djodjonx/neosyringe';\nexport const c = defineBuilderConfig({ injections: [] });\n" }));
    expect(containerOf(empty, 'c').registrations).toEqual([]);
    expect(analysed(projectOf({ 'a.ts': 'export const a = 1;\n' })).containers).toEqual([]);
  }, 20_000);
});

describe('the name of a token', () => {
  it('drops the hash and the prefix, and only them', () => {
    expect(nameOfToken('Pool_6b3ae089')).toBe('Pool');
    expect(nameOfToken('PropertyToken:Pool.url_099e907f')).toBe('Pool.url');
    expect(nameOfToken('snake_case_name_6b3ae089')).toBe('snake_case_name');
    expect(nameOfToken('Plain')).toBe('Plain');
    expect(nameOfToken('a_b')).toBe('a_b');
    expect(nameOfToken('')).toBe('');
  });
});
