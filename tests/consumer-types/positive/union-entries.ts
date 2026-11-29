import {
  defineBuilderConfig,
  useInterface,
  type Container,
  type FactoryContext,
} from '@djodjonx/neosyringe';

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;
type Expect<T extends true> = T;

interface Port {
  n: number;
}
interface Named {
  id: string;
  name: string;
}
class Console implements Named {
  id = 'console';
  name = 'console';
}
class Clock {
  id = 'clock';
  name = 'clock';
}

const port = useInterface<Port>();
const named = useInterface<Named>();

type SyncF = { token: typeof port; useFactory: true; dependencies: []; provider: (c: FactoryContext) => Port };
type AsyncF = { token: typeof port; useFactory: true; dependencies: []; provider: (c: FactoryContext) => Promise<Port> };
type BareF = { token: typeof port; useFactory: true; provider: () => Port };
type ConsoleAlias = { token: typeof named; useExisting: typeof Console };
type ClockAlias = { token: typeof named; useExisting: typeof Clock };

declare const factories: (SyncF | AsyncF | BareF)[];
declare const factoryTuple: [SyncF | AsyncF];
declare const factoriesReadonly: readonly (SyncF | BareF)[];
declare const aliases: (ConsoleAlias | ClockAlias)[];

// A union of right entries of different shapes is accepted: every member is checked, none is refused.
export const onFactories = defineBuilderConfig({ injections: factories });
export const onTuple = defineBuilderConfig({ injections: factoryTuple });
export const onReadonly = defineBuilderConfig({ injections: factoriesReadonly });
export const onAliases = defineBuilderConfig({ injections: aliases });
export type OnFactories = Expect<Equal<typeof onFactories, Container>>;
