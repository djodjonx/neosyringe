import { defineBuilderConfig, useInterface, type FactoryContext } from '@djodjonx/neosyringe';

interface Port {
  n: number;
}
interface Logger {
  id: string;
}
interface Other {
  label: string;
}
class Console {
  id = 'console';
}

const port = useInterface<Port>();
const logger = useInterface<Logger>();
const other = useInterface<Other>();

type BadF = { token: typeof port; useFactory: true; dependencies: []; provider: (c: FactoryContext) => string };
type GoodF = { token: typeof port; useFactory: true; dependencies: []; provider: (c: FactoryContext) => Port };
type BadAlias = { token: typeof other; useExisting: typeof Console };
type GoodAlias = { token: typeof logger; useExisting: typeof Console };

declare const unionArray: (BadF | GoodF)[];
declare const unionTuple: [BadF | GoodF];
declare const unionReadonly: readonly (BadF | GoodF)[];
declare const aliasUnion: (BadAlias | GoodAlias)[];

// A union of a wrong and a right entry is refused: the wrong member is not hidden by the right one.
export const onArray = defineBuilderConfig({ injections: unionArray });
export const onTuple = defineBuilderConfig({ injections: unionTuple });
export const onReadonly = defineBuilderConfig({ injections: unionReadonly });
export const onAlias = defineBuilderConfig({ injections: aliasUnion });
