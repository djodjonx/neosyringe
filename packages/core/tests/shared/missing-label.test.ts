import * as ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import { Analyzer } from '../../src/analyzer';
import { aliasTarget, factoryEntry, type Mistake } from '../helpers/commonMistakes';
import { containerFile, NEO, removeProjects, writeProject } from '../helpers/unresolvedProject';

// What a missing dependency of a factory entry or of an alias target is called (#641): its type argument with it.

afterEach(removeProjects);

/** The message and the chain of each error of the project, sorted by message. */
function found(files: Readonly<Record<string, string>>): [string, string | undefined][] {
  const root = writeProject(files);
  const parsed = ts.getParsedCommandLineOfConfigFile(`${root}/tsconfig.json`, {}, {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
      throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'));
    },
  });
  if (parsed === undefined) throw new Error('the tsconfig did not parse');
  const analyzer = new Analyzer(ts.createProgram(parsed.fileNames, parsed.options), { root, validation: 'strict' });
  return analyzer.extractAllErrors()
    .map((error): [string, string | undefined] => [error.message, error.context?.chain?.join(' -> ')])
    .sort(([left], [right]) => left.localeCompare(right));
}

const sorted = (errors: [string, string][]): [string, string][] => errors.sort(([left], [right]) => left.localeCompare(right));

const expected = ({ errors }: Mistake): [string, string][] => sorted(errors.map((error) => [error.message, error.chain!]));

const missing = (name: string, by: string, consumer: string, where = 'builder nor its parents/extends'): [string, string] => [
  `Missing injection: '${name}' required by '${by}' is not registered in this ${where}`,
  `${consumer} -> ${name}`,
];

describe('the label of a missing dependency', () => {
  it('factory entry label', () => {
    const mistake = factoryEntry();

    expect(found(mistake.files)).toEqual(expected(mistake));
  });

  it('alias target label', () => {
    const mistake = aliasTarget();

    expect(found(mistake.files)).toEqual(expected(mistake));
  });

  it('partial labels', () => {
    const partial = [
      NEO.trimEnd(),
      'interface O {}',
      'interface Al {}',
      'interface Repo<T> { get(): T }',
      'class S {}',
      'export const part = definePartialConfig({',
      '  injections: [',
      '    { token: S, useFactory: true, provider: () => new S(), dependencies: [useInterface<Repo<O>>()] },',
      '    { token: useInterface<Al>(), useExisting: useInterface<Repo<O>>() },',
      '  ],',
      '});',
      '',
    ].join('\n');

    expect(found({ 'src/partial.ts': partial })).toEqual(sorted([
      missing('Repo<O>', 'S', 'S', 'partial config'),
      missing('Repo<O>', 'useInterface<Al>()', 'Al', 'partial config'),
    ]));
  });

  it('other written forms keep their text', () => {
    const factory = (name: string, dependency: string): string =>
      `{ token: ${name}, useFactory: true, provider: () => new ${name}(), dependencies: [useInterface<${dependency}>()] }`;
    const container = containerFile(
      [
        "import type Store from './store.js';",
        'interface O {}',
        'interface U {}',
        'interface Repo<T> { get(): T }',
        'interface Other<T> { get(): T }',
        'interface Third<T> { get(): T }',
        'type Aliased<T> = Third<T>;',
        'class Box<T> { value?: T }',
        ...['Generic', 'ByAlias', 'ByUnion', 'ByClass', 'ByDefault'].map((name) => `class ${name} {}`),
      ],
      [
        factory('Generic', 'Repo<O>'),
        factory('ByAlias', 'Aliased<O>'),
        factory('ByUnion', 'Other<O> | Other<U>'),
        factory('ByClass', 'Box<O>'),
        factory('ByDefault', 'Store<O>'),
      ],
    );
    const files = { 'src/container.ts': container, 'src/store.ts': 'export default interface Store<T> { get(): T }\n' };

    expect(found(files)).toEqual(sorted([
      missing('Repo<O>', 'Generic', 'Generic'),
      missing('Third', 'ByAlias', 'ByAlias'),
      missing('Union', 'ByUnion', 'ByUnion'),
      missing('Box', 'ByClass', 'ByClass'),
      missing('Store', 'ByDefault', 'ByDefault'),
    ]));
  });
});
