import * as ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import { Analyzer } from '../../src/analyzer';
import { NEO, removeProjects, writeProject } from '../helpers/unresolvedProject';

// #586: the reader of a dependency writes the type arguments of an interface token, so its reading records the label.

afterEach(removeProjects);

/** A generic interface another file holds: an import renames or qualifies it, and it stays no `type` alias. */
const SHAPES = 'export interface Store<T> { get(): T }\n';

const SOURCE = `${NEO}
import type { Store as Kept } from './shapes.js';
import type * as shapes from './shapes.js';
interface Closable { close(): void }
type Id<T> = T;
type Of<T> = Repo<T>;
interface Second {}
interface Third {}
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
    generic?: NonNullable<Order>,
    identity?: Id<User>,
    renamedByAlias?: Of<Order>,
    either?: Repo<Order> | Repo<User>,
    imported?: Kept<Order>,
    qualified?: shapes.Store<User>,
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
      dependencies: [
        useInterface<Repo<Item>>(),
        { all: useInterface<Repo<Tag>>() },
        lines,
        Plain,
        useInterface<Id<Order>>(),
        useInterface<Of<Item>>(),
        useInterface<Repo<Order> | Repo<User>>(),
        { all: useInterface<Repo<Order> | Closable>() },
        useInterface<Repo<Item> | undefined>(),
      ],
      provider: () => ({}),
    },
    { token: useInterface<Reader>(), useExisting: useInterface<Repo<Bill>>() },
    { token: useInterface<Second>(), useExisting: useInterface<NonNullable<Order>>() },
    { token: useInterface<Third>(), useExisting: useInterface<Repo<Order> | Closable>() },
    { token: useInterface<Repo<Note> | Closable>(), useValue: { close() {} } },
  ],
});
`;

describe('the label of a dependency', () => {
  it('the three readings of a dependency record its type label', () => {
    const root = writeProject({ 'src/container.ts': SOURCE, 'src/shapes.ts': SHAPES });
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
      alias: ['Reader', 'Second', 'Third'].map((name) => labelOf(serviceNamed(name).aliasTarget)),
      // A message still says what the union registration is written with: only a graph does not draw it.
      unionRegistration: labelOf(serviceNamed('Union')),
    }).toEqual({
      constructor: [
        ['required', 'Repo<Order>'],
        ['optional', 'Repo<User>'],
        ['box', undefined],
        ['plain', undefined],
        ['hidden', undefined],
        ['nullable', undefined],
        ['generic', undefined],
        ['identity', undefined],
        ['renamedByAlias', undefined],
        ['either', undefined],
        ['imported', 'Kept<Order>'],
        ['qualified', 'Store<User>'],
      ],
      inheritedFromTypeParameter: [['inherited', undefined]],
      inheritedWrittenInFull: [['written', 'Repo<Tag>']],
      factory: ['Repo<Item>', 'Repo<Tag>', 'Repo<Line>', undefined, undefined, undefined, undefined, undefined, 'Repo<Item>'],
      alias: ['Repo<Bill>', undefined, undefined],
      unionRegistration: 'Repo<Note>',
    });
  }, 60_000);
});
