import { afterEach, describe, expect, it } from 'vitest';
import { selectBinding } from '@djodjonx/neosyringe-core/context';
import { analyseProject } from '../src/analysis';
import { generatedCode, type GeneratedAnswer } from '../src/panel/generated';
import { withIds } from '../src/panel/protocol';
import { KINDS, POOL, projectOf, removeProjects } from './helpers/projects';

afterEach(removeProjects);

/** The code of the service `name` of the container `container`, and the text it starts at. */
function codeOf(files: Record<string, string>, container: string, name: string, provider?: string): GeneratedAnswer & { at: string } {
  const project = projectOf(files);
  const analysed = analyseProject(project.tsconfig, project.root);
  if ('error' in analysed) return expect.fail(analysed.error);
  const shown = analysed.containers.find((candidate) => candidate.name === container);
  const found = shown && withIds(shown).find(([, registration]) => registration.name === name && registration.provider === provider);
  if (!shown || !found) return expect.fail(`${container}/${name} is not in the project`);
  const answer = generatedCode({ tsconfig: project.tsconfig, container: shown.place, registration: found[1] }, selectBinding());
  return { ...answer, at: 'text' in answer ? answer.text.slice(answer.offset, answer.offset + 60).split('\n')[0] ?? '' : '' };
}

const FILES = { 'app.ts': KINDS, 'db/pool.ts': POOL };

describe('the code the build writes for a service', () => {
  it('is the whole file with its containers replaced', () => {
    const code = codeOf(FILES, 'App', 'Api');
    expect('error' in code).toBe(false);
    if ('error' in code) return;
    expect(code.text).not.toContain('defineBuilderConfig({');
    expect(code.text).toContain('// -- Container --');
    expect(code.text).toContain('export class Host');
  }, 30_000);

  it('opens on the construction of a class, in its own container', () => {
    expect(codeOf(FILES, 'App', 'Api').at).toMatch(/^new Api\(/);
    expect(codeOf(FILES, 'App', 'ILogger', 'ConsoleLogger').at).toMatch(/^new ConsoleLogger\(/);
    const host = codeOf(FILES, 'requests', 'Host');
    expect(host.at).toMatch(/^new Host\(/);
    if ('error' in host) return;
    expect(host.text.slice(0, host.offset)).toContain('NeoLegacyParent');
  }, 30_000);

  it('opens on the copied factory and on the copied value', () => {
    expect(codeOf(FILES, 'App', 'Pool.url').at).toMatch(/^\(\) => 'postgres:\/\/'/);
    expect(codeOf(FILES, 'requests', 'Router').at).toMatch(/^\(c\) => new Router\(/);
    expect(codeOf(FILES, 'App', 'IFront').at).toMatch(/^\{ f: 1 \}/);
  }, 30_000);

  it('opens on the container for a registration that constructs nothing', () => {
    expect(codeOf(FILES, 'App', 'Port').at).toMatch(/^class NeoContainer_/);
    expect(codeOf(FILES, 'requests', 'IReq').at).toMatch(/^class NeoContainer_/);
  }, 30_000);

  it('says why there is no code when the build stops', () => {
    const broken = `import { defineBuilderConfig } from '@djodjonx/neosyringe';
export class Audit {}
export class Service { constructor(public readonly audit: Audit) {} }
export const app = defineBuilderConfig({ injections: [{ token: Service }] });
`;
    const answer = codeOf({ 'app.ts': broken }, 'app', 'Service');
    expect(answer).toMatchObject({ error: expect.stringContaining("'Audit' required by 'Service'") });
  }, 30_000);

  it('says why there is no code when the project cannot be read', () => {
    const place = { file: '/nowhere/app.ts', start: 0, end: 0 };
    const registration = { token: 'A', name: 'A', kind: 'class' as const, tokenKind: 'class' as const, lifecycle: 'singleton' as const, source: '', needs: [], optional: [] };
    const answer = generatedCode({ tsconfig: '/nowhere/tsconfig.json', container: place, registration }, selectBinding());
    expect('error' in answer && answer.error.length > 0).toBe(true);
    expect(generatedCode({ tsconfig: '/nowhere/tsconfig.json', container: place, registration }, { unsupported: 'TypeScript 7.0.2 is refused' })).toEqual({ error: 'TypeScript 7.0.2 is refused' });
  }, 30_000);
});
