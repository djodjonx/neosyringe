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

export let tAny!: any;
export let tUnknown!: unknown;
export let tNever!: never;
export let tVoid!: void;
export let tUndefined!: undefined;
export let tString!: string;
export let tNumber!: number;
export let tBigint!: bigint;
export let tTrue!: true;
export let tSymbol!: symbol;
export let tObject!: object;
export let tUppercase!: Uppercase<string>;
export let tTemplate!: `id-${string}`;
export let tKeyof!: keyof ILogger;

export function generic<T, K extends keyof T>(value: T, key: K, pick: T extends string ? number : never, index: T[K], names: keyof T): [T, K, T[K]] {
  void pick;
  void names;
  return [value, key, index];
}
export type Param<T> = { readonly p: T };
export type Conditional<T> = T extends string ? 'text' : 'other';
