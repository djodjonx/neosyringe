import * as ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import { Analyzer } from '../../src/analyzer';
import * as app from '../../src/app';
import {
  duplicateContainer,
  otherInstantiation,
  sameNameOtherFile,
  undeclared,
  unexportedName,
} from '../helpers/commonMistakes';
import { containerFile, removeProjects, writeProject } from '../helpers/unresolvedProject';

// Acceptance lines of #588 in core: the messages of the analyzer, and (A8) the one function that labels a generic interface.

afterEach(removeProjects);

type Labelled = { tokenId: string; typeLabel?: string };

function analyzerOf(root: string): Analyzer {
  const parsed = ts.getParsedCommandLineOfConfigFile(`${root}/tsconfig.json`, {}, {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
      throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'));
    },
  });
  if (parsed === undefined) throw new Error('the tsconfig did not parse');
  return new Analyzer(ts.createProgram(parsed.fileNames, parsed.options), { root, validation: 'strict' });
}

/** The services of the containers of `src/container.ts`, in the order of their registrations. */
const servicesOf = (root: string): Labelled[] => [...analyzerOf(root).extract().nodes.values()].map((node) => node.service);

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

describe('the common mistakes in the analyzer', () => {
  it.each([
    ['A1', undeclared],
    ['A2', unexportedName],
    ['A3', otherInstantiation],
    ['A4', sameNameOtherFile],
    ['A5', duplicateContainer],
  ])('%s messages', (_line, mistake) => {
    const { files, errors } = mistake();

    const found = analyzerOf(writeProject(files)).extractAllErrors().map((error) => error.message).sort();

    expect(found).toEqual(errors.map((error) => error.message).sort());
  }, 60_000);
});
