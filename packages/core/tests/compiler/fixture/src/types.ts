import { type ILogger, type Id, Repo, makeRepo } from './lib';
import type * as lib from './lib';

export type Pair<A, B> = readonly [A, B];

export let tInterface!: ILogger;
export let tGeneric!: Repo<string>;
export let tNested!: Repo<Repo<string>>;
export let tUnion!: Id;
export let tInlineUnion!: string | undefined;
export let tIntersection!: ILogger & { extra: number };
export let tTuple!: [string, number?];
export let tReadonlyArray!: readonly string[];
export let tArrayGeneric!: Array<string>;
export let tImportType!: import('./lib').ILogger;
export let tQualified!: lib.ILogger;
export let tFunction!: (value: string, count?: number) => boolean;
export let tLiteral!: 'literal';
export let tNumberLiteral!: 7;
export let tAnonymous!: { a: string; b: number };
export let tAlias!: Pair<string, number>;
export let tInstance = new Repo<number>(1);
export let tNotImported = makeRepo();
export let tClass!: typeof Repo;
export let tNull!: null;
export let tBoolean!: boolean;

type Wrap<U> = { readonly u: U };
export type Narrow<T> = T extends string ? Wrap<T> : never;
