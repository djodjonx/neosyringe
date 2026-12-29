import * as ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import { Analyzer } from '../../src/analyzer';
import { NEO, removeProjects, writeProject } from '../helpers/unresolvedProject';

// #586: the reader of a dependency writes the type arguments of an interface token, so its reading records the label.

afterEach(removeProjects);

const SOURCE = `${NEO}
interface Order {}
interface User {}
interface Bill {}
interface Item {}
interface Tag {}
interface Line {}
interface Note {}
interface Repo<T> { get(): T }
type Hidden = Repo<Note>;
class Box<T> { value?: T }
class Plain {}
interface Made {}
interface Reader {}
export class Shop {
  constructor(
    required: Repo<Order>,
    optional?: Repo<User>,
    box?: Box<string>,
    plain?: Plain,
    hidden?: Hidden,
    nullable?: Repo<Bill> | null,
  ) {}
}
class Generic<T> { constructor(inherited: Repo<T>) {} }
export class OfItem extends Generic<Item> {}
class Written { constructor(written?: Repo<Tag>) {} }
export class Heir extends Written {}
const lines = useInterface<Repo<Line>>();
export const app = defineBuilderConfig({
  injections: [
    { token: Shop },
    { token: OfItem },
    { token: Heir },
    {
      token: useInterface<Made>(),
      useFactory: true,
      dependencies: [useInterface<Repo<Item>>(), { all: useInterface<Repo<Tag>>() }, lines, Plain],
      provider: () => ({}),
    },
    { token: useInterface<Reader>(), useExisting: useInterface<Repo<Bill>>() },
  ],
});
`;

describe('the label of a dependency', () => {
  it('the three readings of a dependency record its type label', () => {
    const root = writeProject({ 'src/container.ts': SOURCE });
    const parsed = ts.getParsedCommandLineOfConfigFile(`${root}/tsconfig.json`, {}, {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
        throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'));
      },
    })!;
    const program = ts.createProgram(parsed.fileNames, parsed.options);
    const [graph] = new Analyzer(program, { root, validation: 'strict' }).extractAll();
    const services = [...graph!.nodes.values()].map((node) => node.service);
    const serviceNamed = (name: string) => services.find((service) => service.tokenId.startsWith(`${name}_`))!;
    const edgesOf = (name: string) =>
      serviceNamed(name).dependencyEdges?.map((edge) => [edge.paramName, (edge as { typeLabel?: string }).typeLabel]);
    const labelOf = (reading: object | undefined): unknown => Reflect.get(reading ?? {}, 'typeLabel');

    expect({
      constructor: edgesOf('Shop'),
      inheritedFromTypeParameter: edgesOf('OfItem'),
      inheritedWrittenInFull: edgesOf('Heir'),
      factory: serviceNamed('Made').factoryDependencies?.map(labelOf),
      alias: labelOf(serviceNamed('Reader').aliasTarget),
    }).toEqual({
      constructor: [
        ['required', 'Repo<Order>'],
        ['optional', 'Repo<User>'],
        ['box', undefined],
        ['plain', undefined],
        ['hidden', undefined],
        ['nullable', undefined],
      ],
      inheritedFromTypeParameter: [['inherited', undefined]],
      inheritedWrittenInFull: [['written', 'Repo<Tag>']],
      factory: ['Repo<Item>', 'Repo<Tag>', 'Repo<Line>', undefined],
      alias: 'Repo<Bill>',
    });
  }, 60_000);
});
