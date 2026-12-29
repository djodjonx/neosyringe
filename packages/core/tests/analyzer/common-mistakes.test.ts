import * as ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import { Analyzer } from '../../src/analyzer';
import * as app from '../../src/app';
import { containerFile, removeProjects, writeProject } from '../helpers/unresolvedProject';

// Acceptance line A8 of #588: one function gives the label of a generic interface.

afterEach(removeProjects);

type Labelled = { tokenId: string; typeLabel?: string };

/** The services of the containers of `src/container.ts`, in the order of their registrations. */
function servicesOf(root: string): Labelled[] {
  const parsed = ts.getParsedCommandLineOfConfigFile(`${root}/tsconfig.json`, {}, {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
      throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'));
    },
  });
  if (parsed === undefined) throw new Error('the tsconfig did not parse');
  const program = ts.createProgram(parsed.fileNames, parsed.options);
  const graph = new Analyzer(program, { root, validation: 'strict' }).extract();
  return [...graph.nodes.values()].map((node) => node.service);
}

describe('the label of a generic interface', () => {
  it('A8 tokenLabel', () => {
    const container = containerFile(
      [
        'interface U {}',
        'interface Repo<T> { get(): T }',
        'interface Plain {}',
        'class RepoU implements Repo<U> { get(): U { return {}; } }',
        'class Impl implements Plain {}',
      ],
      ['{ token: useInterface<Repo<U>>(), provider: RepoU }', '{ token: useInterface<Plain>(), provider: Impl }', '{ token: Impl }'],
    );
    const root = writeProject({ 'src/container.ts': container });

    const tokenLabel: unknown = Reflect.get(app, 'tokenLabel');
    expect(typeof tokenLabel).toBe('function');
    const label = tokenLabel as (service: Labelled) => string;

    const services = servicesOf(root);
    expect(services.map((service) => [label(service), service.typeLabel])).toEqual([
      ['Repo<U>', 'Repo<U>'],
      ['Plain', undefined],
      ['Impl', undefined],
    ]);
  }, 60_000);
});
