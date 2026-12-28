import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('@djodjonx/neosyringe-core/generator', () => import('../../core/src/generator/index'));
vi.mock('@djodjonx/neosyringe-core/analyzer', () => import('../../core/src/analyzer/index'));
vi.mock('@djodjonx/neosyringe-core/context', () => import('../../core/src/TSContext'));

import * as ts from 'typescript';
import type { ProgramTransformerExtras } from 'ts-patch';
import { TSContext } from '@djodjonx/neosyringe-core/context';
import neoSyringeTransformer from '../src/transformer';
import { memberKindOf } from './helpers/short-members';

/**
 * T23 B5, inline layout. The ts-patch transformer builds a new Program from the transformed text
 * (`useDirectSymbolNames: true`, the container class written into the user's file), and tsc checks that
 * Program with the consumer's options. A factory the user wrote against the public `FactoryContext` must
 * still type-check there, and so must a consumer that calls `container.on` with the public listener shape.
 */

// A TypeScript Program built in the worker takes about 2 s here and up to 7.4 s under CPU load and coverage (6.6 s on CI run
// 46172197382, job 141072392480), and the 5 s default of vitest cuts it on a slow runner: the test says its own limit,
// as tests/ci/workspace-consumer.test.ts:23-25 does.
const TEST_TIMEOUT = 30_000;

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const extras: ProgramTransformerExtras = { ts };

const COMMON = [
  "import { defineBuilderConfig, type FactoryContext } from '@djodjonx/neosyringe';",
  'export class Logger { log(message: string): void { void message; } }',
  'export class UserService { constructor(readonly logger: Logger) {} }',
  'export class Audit { constructor(readonly logger: Logger) {} }',
  'export class Report { constructor(readonly logger: Logger) {} }',
  'export class Later { constructor(readonly logger: Logger) {} }',
  "const unavailable: FactoryContext = { signal: { aborted: false, addEventListener: () => {}, removeEventListener: () => {} }, resolve: () => { throw new Error('no context'); }, resolveAll: () => [], resolveMany: () => { throw new Error('no context'); } };",
].join('\n');

/** The documented factory forms: unannotated context, annotated with the public type, default parameter, async. */
function factories(): string {
  return [
    '{ token: Logger },',
    '{ token: UserService, useFactory: true, dependencies: [Logger], provider: (ctx) => new UserService(ctx.resolve(Logger)) },',
    '{ token: Audit, useFactory: true, dependencies: [Logger], provider: (ctx: FactoryContext) => new Audit(ctx.resolve(Logger)) },',
    '{ token: Report, useFactory: true, dependencies: [Logger], provider: (ctx: FactoryContext = unavailable) => new Report(ctx.resolve(Logger)) },',
    '{ token: Later, useFactory: true, dependencies: [Logger], provider: async (ctx) => new Later(ctx.resolve(Logger)) },',
  ].join('\n    ');
}

function containerFile(name: string, options: string): string {
  return `${COMMON}
export const container = defineBuilderConfig({
  name: '${name}',
  ${options}
  injections: [
    ${factories()}
  ],
});
`;
}

/**
 * E17 on the transformed Program: `useInterface<Clock>()` and `useProperty(...)` are rewritten to string ids, so the
 * list a user wrote with a class, an interface and a property token must still be accepted by `resolveMany` of the
 * container and of the factory context, and a class token must keep its own value type.
 */
const MANY_FILE = [
  "import { defineBuilderConfig, useInterface, useProperty } from '@djodjonx/neosyringe';",
  'export class Mail { constructor(readonly retries?: number) {} send(): string { return "sent"; } }',
  'export interface Clock { now(): number; }',
  'const clock = useInterface<Clock>();',
  "const retries = useProperty<number>(Mail, 'retries');",
  'export const box = defineBuilderConfig({',
  "  name: 'InlineMany',",
  '  injections: [',
  '    { token: Mail },',
  '    { token: clock, useFactory: true, dependencies: [], provider: () => ({ now: () => 1 }) },',
  '    { token: retries, useFactory: true, dependencies: [], provider: () => 3 },',
  '    {',
  '      token: useInterface<Pair>(), useFactory: true, dependencies: [Mail, clock, retries],',
  '      provider: (ctx) => { const [mail, clockValue] = ctx.resolveMany([Mail, useInterface<Clock>()]); const first: Mail = mail; return { mail: first, ready: clockValue !== undefined }; },',
  '    },',
  '  ],',
  '});',
  'export interface Pair { mail: Mail; ready: boolean; }',
  'export const everything = box.resolveMany([Mail, useInterface<Clock>(), useProperty<number>(Mail, "retries")]);',
  'export const firstMail: Mail = everything[0];',
  '',
].join('\n');

/**
 * E16 on the transformed Program: the interface and property tokens of an `overrideMany` entry are string ids there. A
 * batch of a class, an interface and a property token must compile with no cast, in an open and a closed container, and
 * a class entry whose factory returns another type must still be refused.
 */
function overrideManyFile(name: string, options: string, batch: readonly string[]): string {
  return [
    "import { defineBuilderConfig, useInterface, useProperty } from '@djodjonx/neosyringe';",
    'export class Mail { constructor(readonly retries?: number) {} send(): string { return "sent"; } }',
    'export interface Clock { now(): number; }',
    'const clock = useInterface<Clock>();',
    "const retries = useProperty<number>(Mail, 'retries');",
    'export const box = defineBuilderConfig({',
    `  name: '${name}',`,
    `  ${options}`,
    '  injections: [',
    '    { token: Mail },',
    '    { token: clock, useFactory: true, dependencies: [], provider: () => ({ now: () => 1 }) },',
    '    { token: retries, useFactory: true, dependencies: [], provider: () => 3 },',
    '  ],',
    '});',
    ...batch,
    '',
  ].join('\n');
}

const OVERRIDE_BATCH = [
  'export const mixed = box.overrideMany([',
  '  [Mail, () => new Mail()],',
  '  [useInterface<Clock>(), () => ({ now: () => 2 })],',
  "  [useProperty<number>(Mail, 'retries'), () => 5],",
  ']);',
  'export const byVariable = box.overrideMany([[clock, () => ({ now: () => 3 })], [retries, () => 7]]);',
  'export const coherent = box.overrideMany([[Mail, () => new Mail()] as const, [clock, () => ({ now: () => 4 })] as const]);',
];

const CLOSED = "optimization: { mode: 'closed', roots: [Mail] },";

const OVERRIDE_MANY_WRONG = [
  'export const wrongClass = box.overrideMany([[Mail, () => 42]]);',
  'export const wrongBesideInterface = box.overrideMany([[useInterface<Clock>(), () => ({ now: () => 2 })], [Mail, () => 42]]);',
];

const OVERRIDE_SINGLE_WRONG = ['export const wrongSingle = box.override(Mail, () => 42);'];

// A factory that returns another type than the interface of its token. On the transformed Program the token is a
// typed expression, so the checker refuses it like the one of a class token.
const OVERRIDE_INTERFACE_WRONG = [
  'export const wrongSingle = box.override(useInterface<Clock>(), () => 42);',
  'export const wrongMany = box.overrideMany([[useInterface<Clock>(), () => 42]]);',
];

const OVERRIDE_RIGHT = [
  'export const rightSingle = box.override(Mail, () => new Mail());',
  'export const rightInterface = box.override(useInterface<Clock>(), () => ({ now: () => 2 }));',
  'export const rightMany = box.overrideMany([[Mail, () => new Mail()], [useInterface<Clock>(), () => ({ now: () => 2 })]]);',
];

/**
 * E18 on the transformed Program: the interface and property tokens of a scope value are string ids there. A scope
 * created with both kinds of token must compile with no cast, in an open and a closed container, and a call with no
 * options is refused (the model needs its values).
 */
function scopeInputsFile(name: string, options: string, scopes: readonly string[]): string {
  return [
    "import { defineBuilderConfig, useInterface, useProperty } from '@djodjonx/neosyringe';",
    'export interface Req { id: string; }',
    'export class Svc { constructor(readonly retries = 0) {} }',
    'const request = useInterface<Req>();',
    "const retries = useProperty<number>(Svc, 'retries');",
    'export const box = defineBuilderConfig({',
    `  name: '${name}',`,
    `  ${options}`,
    '  scopeInputs: [request, retries],',
    '  injections: [{ token: Svc }],',
    '});',
    ...scopes,
    '',
  ].join('\n');
}

const SCOPES = [
  'export const scope = box.createScope({',
  '  values: [',
  "    { token: useInterface<Req>(), useValue: { id: 'r1' } },",
  "    { token: useProperty<number>(Svc, 'retries'), useValue: 3 },",
  '  ],',
  '});',
  'export const byVariable = box.createScope({ values: [{ token: retries, useValue: 4 }, { token: request, useValue: { id: "r2" } }] });',
];

/**
 * E20 on the transformed Program: the token of an alias is a string id there and the alias is an accessor of the
 * container class. A read of the alias token and a `resolveMany` of an alias beside its target must compile with no
 * cast in the four layouts, and an alias whose target has not the type of its token must reach an analyzer error.
 */
function aliasFile(name: string, options: string, tail: readonly string[]): string {
  return [
    "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';",
    'export interface Logger { id: string; }',
    'export interface Other { label: string; }',
    "export class Engine { readonly id = 'engine'; }",
    'const logger = useInterface<Logger>();',
    'export const box = defineBuilderConfig({',
    `  name: '${name}',`,
    `  ${options}`,
    '  injections: [{ token: Engine }, { token: logger, useExisting: Engine }],',
    '});',
    ...tail,
    '',
  ].join('\n');
}

/** A multi token and an alias. Closed mode keeps both, so the override guards stay in the class. */
function multiAliasFile(name: string, options: string): string {
  return [
    "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';",
    'export interface Item { n: number }',
    'export interface Alias { n: number }',
    'export class Leaf { n = 1; }',
    'const item = useInterface<Item>();',
    'const alias = useInterface<Alias>();',
    'export const box = defineBuilderConfig({',
    `  name: '${name}',`,
    `  ${options}`,
    '  injections: [',
    '    { token: item, useFactory: true, dependencies: [], multi: true, provider: () => ({ n: 1 }) },',
    '    { token: item, useFactory: true, dependencies: [], multi: true, provider: () => ({ n: 2 }) },',
    '    { token: Leaf },',
    '    { token: alias, useExisting: Leaf },',
    '  ],',
    '});',
    '',
  ].join('\n');
}

const MULTI_ALIAS_CLOSED = "optimization: { mode: 'closed', roots: [item, alias, Leaf] },";

/**
 * One file, every shape the tsc --init project compiles: a sync container, an async container with a
 * disposable service, and a container with a multi token and an alias. testOverrides and observation
 * are transformer flags, so they cover the last two shapes.
 */
function initShapeFile(profile: 'full' | 'minimal'): string {
  const runtime = `runtime: { profile: '${profile}' },`;
  return [
    "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';",
    'export class SyncSvc { n = 1; }',
    'export class AsyncDb { dispose(): void {} }',
    'export interface Item { n: number }',
    'export interface Alias { n: number }',
    'const item = useInterface<Item>();',
    'const alias = useInterface<Alias>();',
    'export const syncBox = defineBuilderConfig({',
    "  name: 'InitSync',",
    `  ${runtime}`,
    '  injections: [{ token: SyncSvc }],',
    '});',
    'export const asyncBox = defineBuilderConfig({',
    "  name: 'InitAsync',",
    `  ${runtime}`,
    '  injections: [',
    '    { token: AsyncDb },',
    '    { token: item, useFactory: true, dependencies: [], provider: async () => ({ n: 1 }) },',
    '  ],',
    '});',
    'export const multiBox = defineBuilderConfig({',
    "  name: 'InitMulti',",
    `  ${runtime}`,
    '  injections: [',
    '    { token: item, useFactory: true, dependencies: [], multi: true, provider: () => ({ n: 1 }) },',
    '    { token: item, useFactory: true, dependencies: [], multi: true, provider: () => ({ n: 2 }) },',
    '    { token: SyncSvc },',
    '    { token: alias, useExisting: SyncSvc },',
    '  ],',
    '});',
    '',
  ].join('\n');
}

const ALIAS_READS = [
  'export const viaAlias: Logger = box.resolve(logger);',
  'export const viaType: Logger = box.resolve(useInterface<Logger>());',
  'export const both = box.resolveMany([logger, Engine]);',
  'export const engine: Engine = both[1];',
];


/**
 * E17 on the transformed Program, factory side: a factory annotated with the public `FactoryContext` reads tokens through
 * `resolve` and `resolveMany` of that type. The interface and property tokens are typed expressions there, not bare
 * strings, so the public signatures (`Token<T>`) accept them and give the value type back.
 */
function ctxFile(
  name: string,
  body: readonly string[],
  tail: readonly string[] = [],
  head: readonly string[] = [],
  extra: { readonly dependencies?: readonly string[]; readonly injections?: readonly string[] } = {},
): string {
  return [
    "import { defineBuilderConfig, useInterface, useProperty, type FactoryContext, type Token } from '@djodjonx/neosyringe';",
    'export class Mail { constructor(readonly retries?: number) {} send(): string { return "sent"; } }',
    'export interface Clock { now(): number; }',
    'export interface Pair { mail: Mail; ready: boolean; }',
    'const clock = useInterface<Clock>();',
    "const retries = useProperty<number>(Mail, 'retries');",
    ...head,
    // `{ all: clock }` reads a list: the parent registers it with `multi`, and the box overrides the single one.
    `const base = defineBuilderConfig({ name: '${name}Base', injections: [{ token: clock, useFactory: true, dependencies: [], provider: () => ({ now: () => 0 }), multi: true }] });`,
    'export const box = defineBuilderConfig({',
    `  name: '${name}',`,
    '  useContainer: base,',
    '  injections: [',
    '    { token: Mail },',
    '    { token: clock, scoped: true, useFactory: true, dependencies: [], provider: () => ({ now: () => 1 }) },',
    '    { token: retries, useFactory: true, dependencies: [], provider: () => 3 },',
    ...(extra.injections ?? []),
    '    {',
    `      token: useInterface<Pair>(), useFactory: true, dependencies: [Mail, clock, { all: clock }, retries${(extra.dependencies ?? []).map((dep) => `, ${dep}`).join('')}],`,
    '      provider: (ctx: FactoryContext) => {',
    ...body.map((line) => `        ${line}`),
    '        return { mail: new Mail(), ready: true };',
    '      },',
    '    },',
    '  ],',
    '});',
    ...tail,
    '',
  ].join('\n');
}

const CTX_READS = [
  "const both = ctx.resolveMany([Mail, useInterface<Clock>(), useProperty<number>(Mail, 'retries')]);",
  'const one = ctx.resolve(useInterface<Clock>());',
  'const all = ctx.resolveAll(useInterface<Clock>());',
  'void [both, one, all];',
];

const CTX_VALUES = [
  "const both = ctx.resolveMany([Mail, useInterface<Clock>(), useProperty<number>(Mail, 'retries')]);",
  'const mail: Mail = both[0];',
  'const typed: Clock = both[1];',
  'const retried: number = both[2];',
  'const wrong: string = both[1];',
  'void [mail, typed, retried, wrong];',
];

/**
 * Shapes of the token list: `as const` tuple, a dynamic `Token[]`, an empty list, a union element. A dynamic list is
 * read in the factory context only: `box.resolveMany(list)` is refused by the analyzer (NEO_UNKNOWN_CONTAINER, the list
 * must be literal).
 */
const SHAPE_HEAD = [
  'const list: Token<unknown>[] = [Mail, useInterface<Clock>()];',
  'const which = Math.random() > 0.5 ? Mail : useInterface<Clock>();',
];
const SHAPE_BODY = [
  'const fixed = ctx.resolveMany([Mail, useInterface<Clock>()] as const);',
  'const dynamic = ctx.resolveMany(list);',
  'const none = ctx.resolveMany([]);',
  'const picked = ctx.resolveMany([which]);',
  'void [fixed, dynamic, none, picked];',
];
const SHAPE_TAIL = [
  'export const fixedValues = box.resolveMany([Mail, useInterface<Clock>()] as const);',
  'export const noneValues = box.resolveMany([]);',
  'export const pickedValues = box.resolveMany([which]);',
];
const SHAPE_WRONG_BODY = [
  'const fixed = ctx.resolveMany([Mail, useInterface<Clock>()] as const);',
  'const wrongFixed: string = fixed[1];',
  'const picked = ctx.resolveMany([which]);',
  'const wrongPicked: string = picked[0];',
  'void [wrongFixed, wrongPicked];',
];

/** 1000 interface tokens, one `resolveMany` of all of them in a factory annotated with the public context. */
const MANY_COUNT = 1000;
function ctxManyFile(): string {
  // One shape for the 1000 interfaces: one class provides all of them, each token an alias of it, so the container the
  // transformer emits stays small. Measured on this fixture: 1000 `useValue` registrations took 2.9 s to transform and
  // type-check, 1000 aliases of one class 1.4 s; 1000 factory registrations fail TS2563 (control flow analysis).
  const interfaces = Array.from({ length: MANY_COUNT }, (_, index) => `export interface Part${index} { part: number; }`);
  const tokens = Array.from({ length: MANY_COUNT }, (_, index) => `useInterface<Part${index}>()`);
  const aliases = tokens.map((token) => `    { token: ${token}, useExisting: Source },`);
  // The factory declares the 1000 tokens it reads.
  return ctxFile(
    'InlineCtxMany1000',
    [`const parts = ctx.resolveMany([${tokens.join(', ')}]);`, `const last: Part${MANY_COUNT - 1} = parts[${MANY_COUNT - 1}];`, 'void last;'],
    [],
    [...interfaces, 'export class Source { part = 1; }'],
    { dependencies: tokens, injections: ['    { token: Source },', ...aliases] },
  );
}

/**
 * A factory of another file, copied into the container of this one: its text holds an interface token and its context is
 * annotated with the public type. The copy is rebound by name (the container file only knows `Clock` as `AppClock`), so the typed
 * rewrite must leave the type text in place.
 */
const FOREIGN_PARTIAL = [
  "import { definePartialConfig, useInterface, type FactoryContext } from '@djodjonx/neosyringe';",
  'export interface Clock { now(): number; }',
  'export interface Stamp { stamped(): number; }',
  'export const part = definePartialConfig({',
  '  expects: [useInterface<Clock>()],',
  '  injections: [',
  '    {',
  '      token: useInterface<Stamp>(), useFactory: true, dependencies: [useInterface<Clock>()],',
  '      provider: (ctx: FactoryContext) => { const clock: Clock = ctx.resolve(useInterface<Clock>()); return { stamped: () => clock.now() + 1 }; },',
  '    },',
  '  ],',
  '});',
  '',
].join('\n');

const FOREIGN_CONTAINER = [
  "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';",
  "import { part, type Clock as AppClock, type Stamp } from './foreign-partial';",
  'export const box = defineBuilderConfig({',
  "  name: 'InlineForeign',",
  '  extends: [part],',
  '  injections: [{ token: useInterface<AppClock>(), useFactory: true, dependencies: [], provider: () => ({ now: () => 41 }) }],',
  '});',
  'const stamp: Stamp = box.resolve(useInterface<Stamp>());',
  'export const stamped: number = stamp.stamped();',
  '',
].join('\n');

/**
 * E17 on the transformed Program: `useProperty` returns `PropertyToken<T, InstanceType<C>>`. A token that a user annotates with
 * the class (`PropertyToken<number, Mail>`) must stay assignable once the call is a typed id: the `__class` of the id is the
 * one of the source type (`unknown` when `C` is defaulted, the instance type when `C` is inferred or explicit).
 */
function propertyClassFile(name: string, token: string): string {
  return [
    "import { defineBuilderConfig, useProperty, type PropertyToken } from '@djodjonx/neosyringe';",
    'export class Mail { constructor(readonly retries?: number) {} send(): string { return "sent"; } }',
    'export class Other { ping(): number { return 1; } }',
    token,
    'export const box = defineBuilderConfig({',
    `  name: '${name}',`,
    '  injections: [{ token: Mail }, { token: retries, useFactory: true, dependencies: [], provider: () => 3 }],',
    '});',
    '',
  ].join('\n');
}

/**
 * L1b on the transformed Program. The generated class is what `tsc` checks. `resolve(Greeter)` must infer `Greeter`:
 * `.greet()` has no diagnostic, and a `number` binding is exactly one TS2322. No factory context in the file.
 */
const RESOLVE_CLASS = [
  "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
  'export class Greeter { constructor(readonly retries?: number) {} greet(): string { return "hello"; } }',
  'export const container = defineBuilderConfig({',
  "  name: 'ResolveClass',",
  '  injections: [{ token: Greeter }],',
  '});',
  'export const greeted = container.resolve(Greeter).greet();',
  'export const n: number = container.resolve(Greeter);',
  '',
].join('\n');

/** L1b: `resolveAll` uses the same first overload, so a class token infers an array of the class. */
const RESOLVE_ALL = [
  "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
  'export class Greeter { constructor(readonly retries?: number) {} greet(): string { return "hello"; } }',
  'export const container = defineBuilderConfig({',
  "  name: 'ResolveAllClass',",
  '  injections: [{ token: Greeter, multi: true }],',
  '});',
  'export const greeted = container.resolveAll(Greeter).map((item) => item.greet());',
  'export const n: number = container.resolveAll(Greeter);',
  '',
].join('\n');

/**
 * L1b on the transformed Program, FactoryContext-free. The L1 rewrite types the interface token, and
 * `resolve` of that token must infer the interface: `.now()` has no diagnostic, and a `number` binding is one TS2322.
 */
const RESOLVE_INTERFACE = [
  "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';",
  'export interface Clock { now(): number; }',
  'const clock = useInterface<Clock>();',
  'export const container = defineBuilderConfig({',
  "  name: 'ResolveClock',",
  '  injections: [{ token: clock, useFactory: true, dependencies: [], provider: () => ({ now: () => 1 }) }],',
  '});',
  'export const read = container.resolve(clock).now();',
  'export const n: number = container.resolve(clock);',
  '',
].join('\n');

/** L1b on a closed container: the same typed overload, with the class as the only root. */
const RESOLVE_CLOSED = [
  "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
  'export class Greeter { constructor(readonly retries?: number) {} greet(): string { return "hello"; } }',
  'export const container = defineBuilderConfig({',
  "  name: 'ResolveClosed',",
  '  injections: [{ token: Greeter }],',
  "  optimization: { mode: 'closed', roots: [Greeter] },",
  '});',
  'export const greeted = container.resolve(Greeter).greet();',
  'export const n: number = container.resolve(Greeter);',
  '',
].join('\n');

/** L1b: `useProperty` infers the property value. `.toFixed` has no diagnostic, and a `string` binding is one TS2322. */
const RESOLVE_PROPERTY = [
  "import { defineBuilderConfig, useProperty } from '@djodjonx/neosyringe';",
  'export class Greeter { constructor(readonly retries?: number) {} greet(): string { return "hello"; } }',
  "const retries = useProperty<number>(Greeter, 'retries');",
  'export const container = defineBuilderConfig({',
  "  name: 'ResolveProperty',",
  '  injections: [{ token: retries, useFactory: true, dependencies: [], provider: () => 3 }],',
  '});',
  'export const read = container.resolve(retries).toFixed(0);',
  'export const bad: string = container.resolve(retries);',
  '',
].join('\n');

const FILES: Record<string, string> = {
  'open.ts': containerFile('InlineOpen', ''),
  'closed.ts': containerFile('InlineClosed', "optimization: { mode: 'closed', roots: [UserService, Later] },"),
  'minimal.ts': containerFile('InlineMinimal', "runtime: { profile: 'minimal' },"),
  'consumer.ts': [
    "import type { Token } from '@djodjonx/neosyringe';",
    "import { container as open, UserService } from './open';",
    "import { container as closed } from './closed';",
    '',
    'const printed: string[] = [];',
    'export const stopOpen: () => void = open.on(',
    "  'resolve',",
    '  (token: Token<unknown>, instance: unknown) => { printed.push(String(token), String(instance)); },',
    ');',
    'export const stopClosed: () => void = closed.on(',
    "  'resolve',",
    '  (token: Token<unknown>, instance: unknown) => { printed.push(String(token), String(instance)); },',
    ');',
    'export const user: UserService = open.resolve(UserService);',
    // A token no registration names: a list read of a token registered without multi is refused (#577).
    'export class Unlisted { id = 1; }',
    'export const everyone: Unlisted[] = open.resolveAll(Unlisted);',
    '',
  ].join('\n'),
  'many.ts': MANY_FILE,
  'foreign-partial.ts': FOREIGN_PARTIAL,
  'foreign.ts': FOREIGN_CONTAINER,
  'ctx-reads.ts': ctxFile('InlineCtxReads', CTX_READS),
  'ctx-values.ts': ctxFile('InlineCtxValues', CTX_VALUES),
  'ctx-shapes.ts': ctxFile('InlineCtxShapes', SHAPE_BODY, SHAPE_TAIL, SHAPE_HEAD),
  'ctx-shapes-wrong.ts': ctxFile('InlineCtxShapesWrong', SHAPE_WRONG_BODY, [], SHAPE_HEAD),
  'ctx-many-1000.ts': ctxManyFile(),
  'override-many-open.ts': overrideManyFile('InlineOverrideOpen', '', OVERRIDE_BATCH),
  'override-many-closed.ts': overrideManyFile('InlineOverrideClosed', "optimization: { mode: 'closed', roots: [Mail] },", OVERRIDE_BATCH),
  'scope-inputs-open.ts': scopeInputsFile('InlineScopeOpen', '', SCOPES),
  'scope-inputs-closed.ts': scopeInputsFile('InlineScopeClosed', "optimization: { mode: 'closed', roots: [Svc] },", SCOPES),
  'scope-inputs-minimal-open.ts': scopeInputsFile('InlineScopeMinimalOpen', "runtime: { profile: 'minimal' },", SCOPES),
  'scope-inputs-minimal-closed.ts': scopeInputsFile(
    'InlineScopeMinimalClosed',
    "runtime: { profile: 'minimal' }, optimization: { mode: 'closed', roots: [Svc] },",
    SCOPES,
  ),
  'scope-inputs-wrong.ts': scopeInputsFile('InlineScopeWrong', '', ['export const none = box.createScope();']),
  'alias-open.ts': aliasFile('InlineAliasOpen', '', ALIAS_READS),
  'alias-closed.ts': aliasFile('InlineAliasClosed', "optimization: { mode: 'closed', roots: [logger, Engine] },", ALIAS_READS),
  'alias-minimal-open.ts': aliasFile('InlineAliasMinimalOpen', "runtime: { profile: 'minimal' },", ALIAS_READS),
  'alias-minimal-closed.ts': aliasFile(
    'InlineAliasMinimalClosed',
    "runtime: { profile: 'minimal' }, optimization: { mode: 'closed', roots: [logger, Engine] },",
    ALIAS_READS,
  ),
  'alias-wrong.ts': [
    "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';",
    'export interface Other { label: string; }',
    "export class Engine { readonly id = 'engine'; }",
    'export const box = defineBuilderConfig({',
    "  name: 'InlineAliasWrong',",
    '  injections: [{ token: Engine }, { token: useInterface<Other>(), useExisting: Engine }],',
    '});',
    '',
  ].join('\n'),
  'override-many-wrong.ts': overrideManyFile('InlineOverrideWrong', '', OVERRIDE_MANY_WRONG),
  'override-many-wrong-closed.ts': overrideManyFile('InlineOverrideWrongClosed', CLOSED, OVERRIDE_MANY_WRONG),
  'override-wrong.ts': overrideManyFile('InlineOverrideSingleWrong', '', OVERRIDE_SINGLE_WRONG),
  'override-wrong-closed.ts': overrideManyFile('InlineOverrideSingleWrongClosed', CLOSED, OVERRIDE_SINGLE_WRONG),
  'override-interface-wrong.ts': overrideManyFile('InlineOverrideInterfaceWrong', '', OVERRIDE_INTERFACE_WRONG),
  'override-interface-wrong-closed.ts': overrideManyFile('InlineOverrideInterfaceWrongClosed', CLOSED, OVERRIDE_INTERFACE_WRONG),
  'override-right.ts': overrideManyFile('InlineOverrideRight', '', OVERRIDE_RIGHT),
  'override-right-closed.ts': overrideManyFile('InlineOverrideRightClosed', CLOSED, OVERRIDE_RIGHT),
  'property-class-explicit.ts': propertyClassFile('PropClassExplicit', "export const retries: PropertyToken<number, Mail> = useProperty<number, typeof Mail>(Mail, 'retries');"),
  'property-class-inferred.ts': propertyClassFile('PropClassInferred', "export const retries: PropertyToken<number, Mail> = useProperty(Mail, 'retries');"),
  'property-class-defaulted.ts': propertyClassFile('PropClassDefaulted', "export const retries: PropertyToken<number> = useProperty<number>(Mail, 'retries');"),
  'property-class-wrong.ts': propertyClassFile('PropClassWrong', "export const retries: PropertyToken<number, Other> = useProperty<number, typeof Mail>(Mail, 'retries');"),
  'resolve-class.ts': RESOLVE_CLASS,
  'resolve-all.ts': RESOLVE_ALL,
  'resolve-interface.ts': RESOLVE_INTERFACE,
  'resolve-closed.ts': RESOLVE_CLOSED,
  'resolve-property.ts': RESOLVE_PROPERTY,
  'multi-alias-open.ts': multiAliasFile('InlineMultiAlias', ''),
  'multi-alias-closed.ts': multiAliasFile('InlineMultiAliasClosed', MULTI_ALIAS_CLOSED),
};

let dir = '';
let previousCwd = '';
let initDir = '';

beforeAll(() => {
  previousCwd = process.cwd();
  dir = realpathSync(mkdtempSync(path.join(tmpdir(), 't23-inline-')));
  writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify({
    compilerOptions: {
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'bundler',
      strict: true,
      skipLibCheck: true,
      noUncheckedIndexedAccess: true,
      exactOptionalPropertyTypes: true,
      noPropertyAccessFromIndexSignature: true,
      noUncheckedSideEffectImports: true,
      isolatedModules: true,
      verbatimModuleSyntax: true,
      lib: ['ES2022'],
      types: [],
      baseUrl: REPO,
      paths: { '@djodjonx/neosyringe': ['packages/neosyringe/src/index.ts'] },
    },
  }));
  for (const [name, text] of Object.entries(FILES)) writeFileSync(path.join(dir, name), text);
  process.chdir(dir);
});

afterEach(() => {
  vi.restoreAllMocks();
  TSContext.reset();
});

afterAll(() => {
  process.chdir(previousCwd);
  rmSync(dir, { recursive: true, force: true });
  if (initDir !== '') rmSync(initDir, { recursive: true, force: true });
});

function programOf(files: readonly string[]): ts.Program {
  const config = ts.readConfigFile(path.join(dir, 'tsconfig.json'), ts.sys.readFile);
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, dir, undefined, path.join(dir, 'tsconfig.json'));
  return ts.createProgram(files.map((file) => path.join(dir, file)), parsed.options);
}

/** `TS2345 open.ts:18:9 message`, one line per diagnostic of the user's files in the transformed program. */
function diagnosticsOf(files: readonly string[], config: { testOverrides?: boolean; observation?: boolean } = {}): string[] {
  const transformed = neoSyringeTransformer(programOf(files), undefined, config, extras);
  const found: string[] = [];
  for (const diagnostic of ts.getPreEmitDiagnostics(transformed)) {
    const file = diagnostic.file;
    if (!file || file.fileName.includes('node_modules') || !file.fileName.startsWith(dir.replace(/\\/g, '/') + '/')) continue;
    const position = file.getLineAndCharacterOfPosition(diagnostic.start ?? 0);
    const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ');
    found.push(`TS${diagnostic.code} ${path.basename(file.fileName)}:${position.line + 1}:${position.character + 1} ${message}`);
  }
  return found;
}

/** The diagnostics of `files`, or one line that says the transformer threw: a test then fails on what it expects. */
function diagnosticsOrThrown(files: readonly string[]): string[] {
  try {
    return diagnosticsOf(files);
  } catch (error) {
    return [`threw: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`];
  }
}

function transformedText(name: string): string {
  const transformed = neoSyringeTransformer(programOf([name]), undefined, {}, extras);
  const file = transformed.getSourceFile(path.join(dir, name));
  if (!file) throw new Error(`missing ${name} in the transformed program`);
  return file.text;
}

/** The transformed `foreign.ts` and `foreign-partial.ts`, transpiled to CommonJS and run against the built runtime. */
function runForeign(): Record<string, unknown> {
  const transformed = neoSyringeTransformer(programOf(['foreign.ts']), undefined, {}, extras);
  const runtime = createRequire(import.meta.url)(path.join(REPO, 'packages/neosyringe/dist/index.cjs')) as Record<string, unknown>;
  const modules = new Map<string, Record<string, unknown>>();
  const load = (name: string): Record<string, unknown> => {
    const known = modules.get(name);
    if (known) return known;
    const file = transformed.getSourceFile(path.join(dir, `${name}.ts`));
    if (!file) throw new Error(`missing ${name} in the transformed program`);
    const javascript = ts.transpileModule(file.text, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
    const exported: Record<string, unknown> = {};
    modules.set(name, exported);
    const run = new Function('exports', 'require', javascript) as (exports: Record<string, unknown>, require: (id: string) => unknown) => void;
    run(exported, (id) => (id === '@djodjonx/neosyringe' ? runtime : load(id.replace(/^\.\//, ''))));
    return exported;
  };
  return load('foreign');
}

describe('T23 B5 the transformed program type-checks with the consumer options (inline layout)', () => {
  it('T23-R1 factories written against the public FactoryContext, in an open container, raise no diagnostic', () => {
    expect(diagnosticsOf(['open.ts'])).toEqual([]);
  }, TEST_TIMEOUT);

  it('T23-R1 the same factories in a closed container (direct reads, internal resolvers) raise no diagnostic', () => {
    expect(diagnosticsOf(['closed.ts'])).toEqual([]);
  }, TEST_TIMEOUT);

  it('T23-R1 the same factories in a minimal container raise no diagnostic', () => {
    expect(diagnosticsOf(['minimal.ts'])).toEqual([]);
  }, TEST_TIMEOUT);

  it('T23-R2 a consumer that types its resolve listener with the public Token shape raises no diagnostic', () => {
    expect(diagnosticsOf(['open.ts', 'closed.ts', 'consumer.ts'])).toEqual([]);
  }, TEST_TIMEOUT);

  it('E17-P17 resolveMany takes a class, an interface and a property token on the transformed program, in the container and in a factory context', () => {
    expect(diagnosticsOf(['many.ts'])).toEqual([]);
  }, TEST_TIMEOUT);

  it('E17-P18 a factory annotated with the public FactoryContext resolves and lists an interface and a property token with no diagnostic', () => {
    expect(diagnosticsOf(['ctx-reads.ts'])).toEqual([]);
  }, TEST_TIMEOUT);

  it('E17-P20 the value types of resolveMany are precise on the transformed program: an interface token gives its interface, a wrong read is refused once', () => {
    const found = diagnosticsOf(['ctx-values.ts']);
    expect(found.map((line) => line.replace(/:\d+:\d+/, ''))).toEqual(["TS2322 ctx-values.ts Type 'Clock' is not assignable to type 'string'."]);
  }, TEST_TIMEOUT);

  it('E17-P21 a readonly tuple, a dynamic Token[], an empty list and a union element type-check, in a factory context and in the container', () => {
    expect(diagnosticsOf(['ctx-shapes.ts'])).toEqual([]);
  }, TEST_TIMEOUT);

  it('E17-P21 a wrong read of a readonly tuple and of a union element is refused with the type of the token', () => {
    const found = diagnosticsOf(['ctx-shapes-wrong.ts']);
    expect(found.map((line) => line.replace(/:\d+:\d+/, ''))).toEqual([
      "TS2322 ctx-shapes-wrong.ts Type 'Clock' is not assignable to type 'string'.",
      "TS2322 ctx-shapes-wrong.ts Type 'Mail | Clock' is not assignable to type 'string'.   Type 'Mail' is not assignable to type 'string'.",
    ]);
  }, TEST_TIMEOUT);

  it('E17-P23 a factory copied from a partial of another file, with an interface token in its text, type-checks and the module runs', () => {
    expect(diagnosticsOf(['foreign.ts'])).toEqual([]);
    expect(runForeign().stamped).toBe(42);
  }, TEST_TIMEOUT);

  it('E17-P22 the 1000-token resolveMany is made inside the factory, and the factory declares every token', () => {
    const source = ctxManyFile();
    const factory = source.slice(source.indexOf('provider: (ctx: FactoryContext) => {'));
    expect(factory.slice(0, factory.indexOf('return { mail'))).toContain('ctx.resolveMany([useInterface<Part0>(),');
    expect(source).not.toContain('readMany');
    const declared = source.slice(source.indexOf('dependencies: [Mail, clock'), source.indexOf('provider: (ctx: FactoryContext)'));
    expect(declared).toContain(`useInterface<Part${MANY_COUNT - 1}>()`);
  });

  it('E17-P22 1000 interface tokens in one resolveMany of a FactoryContext compile on the transformed program', () => {
    expect(diagnosticsOf(['ctx-many-1000.ts'])).toEqual([]);
  }, TEST_TIMEOUT);

  it('E17-P24 a property token annotated with its class compiles on the transformed program: explicit C, inferred C, defaulted C', () => {
    for (const name of ['property-class-explicit.ts', 'property-class-inferred.ts', 'property-class-defaulted.ts']) {
      expect(diagnosticsOrThrown([name]), name).toEqual([]);
    }
  }, TEST_TIMEOUT);

  it('E17-P24 a property token annotated with another class is refused on the transformed program, with the instance type in the message', () => {
    const found = diagnosticsOf(['property-class-wrong.ts']);
    expect(found.map((line) => line.replace(/:\d+:\d+.*$/, ''))).toEqual(['TS2322 property-class-wrong.ts']);
    expect(found.join('\n')).toMatch(/'Mail'.*'Other'/);
  }, TEST_TIMEOUT);

  it('T23-S3 transformed Program: multi token, alias, testOverrides, open and closed', () => {
    expect(diagnosticsOf(['multi-alias-open.ts'], { testOverrides: true })).toEqual([]);
    expect(diagnosticsOf(['multi-alias-closed.ts'], { testOverrides: true })).toEqual([]);
  }, TEST_TIMEOUT);

  it('T23-S3 transformed Program: multi token, alias, testOverrides, open and closed with observation', () => {
    expect(diagnosticsOf(['multi-alias-open.ts'], { testOverrides: true, observation: true })).toEqual([]);
    expect(diagnosticsOf(['multi-alias-closed.ts'], { testOverrides: true, observation: true })).toEqual([]);
  }, TEST_TIMEOUT);

  it('E16-P17 overrideMany takes a class, an interface and a property token on the transformed program, open and closed', () => {
    expect(diagnosticsOf(['override-many-open.ts'], { testOverrides: true })).toEqual([]);
    expect(diagnosticsOf(['override-many-closed.ts'], { testOverrides: true })).toEqual([]);
  }, TEST_TIMEOUT);

  it('E16-P18 a class entry whose factory returns another type is still refused on the transformed program, alone and beside an interface entry', () => {
    const found = diagnosticsOf(['override-many-wrong.ts'], { testOverrides: true });
    expect(found.map((line) => line.replace(/:\d+:\d+.*$/, ''))).toEqual(['TS2345 override-many-wrong.ts', 'TS2345 override-many-wrong.ts']);
  }, TEST_TIMEOUT);

  it('E16-P19 overrideMany without testOverrides refuses a wrong factory return on the transformed program', () => {
    for (const name of ['override-many-wrong.ts', 'override-many-wrong-closed.ts']) {
      const found = diagnosticsOf([name]);
      expect(found.map((line) => line.replace(/:\d+:\d+.*$/, '')), name).toEqual([`TS2345 ${name}`, `TS2345 ${name}`]);
    }
  }, TEST_TIMEOUT);

  it('E16-P20 override without testOverrides refuses a wrong factory return on the transformed program', () => {
    for (const name of ['override-wrong.ts', 'override-wrong-closed.ts']) {
      const found = diagnosticsOf([name]);
      expect(found.map((line) => line.replace(/:\d+:\d+.*$/, '')), name).toEqual([`TS2322 ${name}`]);
      // The same call on a build with test overrides gives the same diagnostics.
      expect(diagnosticsOf([name], { testOverrides: true }).map((line) => line.replace(/:\d+:\d+.*$/, '')), name).toEqual([`TS2322 ${name}`]);
    }
  }, TEST_TIMEOUT);

  it('E16-P21 right factories compile without testOverrides', () => {
    expect(diagnosticsOf(['override-right.ts'])).toEqual([]);
    expect(diagnosticsOf(['override-right-closed.ts'])).toEqual([]);
  }, TEST_TIMEOUT);

  it('E16-P22 a wrong factory for an interface token is refused on the transformed program, as the one of a class token (E16-P22 inverted: it compiled before)', () => {
    for (const name of ['override-interface-wrong.ts', 'override-interface-wrong-closed.ts']) {
      // `override` has one signature (TS2322 on the factory), `overrideMany` one too (TS2345 on the list).
      const expected = [`TS2322 ${name}`, `TS2345 ${name}`];
      expect(diagnosticsOf([name]).map((line) => line.replace(/:\d+:\d+.*$/, '')), name).toEqual(expected);
      expect(diagnosticsOf([name], { testOverrides: true }).map((line) => line.replace(/:\d+:\d+.*$/, '')), `${name} with testOverrides`).toEqual(expected);
    }
  }, TEST_TIMEOUT);

  it('E18-P16 createScope takes the values of an interface and a property token on the transformed program, open and closed', () => {
    expect(diagnosticsOf(['scope-inputs-open.ts'])).toEqual([]);
    expect(diagnosticsOf(['scope-inputs-closed.ts'])).toEqual([]);
  }, TEST_TIMEOUT);

  it('E18-P16 createScope takes the same values on a minimal container, open and closed', () => {
    expect(diagnosticsOf(['scope-inputs-minimal-open.ts'])).toEqual([]);
    expect(diagnosticsOf(['scope-inputs-minimal-closed.ts'])).toEqual([]);
  }, TEST_TIMEOUT);

  it('E18-P16 createScope with no options is refused on the transformed program', () => {
    const found = diagnosticsOf(['scope-inputs-wrong.ts']);
    expect(found.map((line) => line.replace(/:\d+:\d+.*$/, ''))).toEqual(['TS2554 scope-inputs-wrong.ts']);
  }, TEST_TIMEOUT);

  it('E20-P23 an alias token is read and listed beside its target with no cast, open and closed, full and minimal', () => {
    for (const name of ['alias-open.ts', 'alias-closed.ts', 'alias-minimal-open.ts', 'alias-minimal-closed.ts']) {
      expect(diagnosticsOrThrown([name]), name).toEqual([]);
      // A short name holds no token: the row of the alias token names its accessor, and the class declares that member.
      const text = transformedText(name);
      const accessor = /token === "Logger_[0-9a-f]+"\) return this\.([\w$]+)\(\)/.exec(text)?.[1];
      expect(accessor, `${name}: the row of the alias token`).toBeDefined();
      expect(memberKindOf(accessor ?? ''), `${name}: an accessor of the alias`).toMatch(/^(?:direct|read)$/);
      expect(text, `${name}: the container has an accessor of the alias`).toContain(`private ${accessor ?? ''}(`);
    }
  }, TEST_TIMEOUT);

  it('E20-P23 an alias whose target has not the type of its token reaches an analyzer error', () => {
    expect(diagnosticsOrThrown(['alias-wrong.ts']).join('\n')).toMatch(/TS9997 alias-wrong\.ts:\d+:\d+ \[NeoSyringe\].*not assignable to token type 'Other'/);
  }, TEST_TIMEOUT);

  it('T23-R2 the inline program is really transformed: the container class is in the user file', () => {
    expect(transformedText('open.ts')).toContain('class NeoContainer_');
  }, TEST_TIMEOUT);

  it('L1b-P1 container.resolve(Greeter) on the transformed program infers Greeter', () => {
    const found = diagnosticsOf(['resolve-class.ts']);
    expect(found.filter((line) => line.includes('.greet') || line.startsWith('TS2571'))).toEqual([]);
    expect(found.map((line) => line.replace(/:\d+:\d+/, ''))).toEqual([
      "TS2322 resolve-class.ts Type 'Greeter' is not assignable to type 'number'.",
    ]);
  }, TEST_TIMEOUT);

  it('L1b-W1 container.resolveAll(Greeter) on the transformed program infers Greeter[]', () => {
    const found = diagnosticsOf(['resolve-all.ts']);
    expect(found.filter((line) => line.includes('.greet') || line.startsWith('TS2571'))).toEqual([]);
    expect(found.map((line) => line.replace(/:\d+:\d+/, ''))).toEqual([
      "TS2322 resolve-all.ts Type 'Greeter[]' is not assignable to type 'number'.",
    ]);
  }, TEST_TIMEOUT);

  it('L1b-P2 a FactoryContext-free resolve of an interface token typed by the L1 rewrite infers the interface', () => {
    const found = diagnosticsOf(['resolve-interface.ts']);
    expect(found.filter((line) => line.includes('.now') || line.startsWith('TS2571'))).toEqual([]);
    expect(found.map((line) => line.replace(/:\d+:\d+/, ''))).toEqual([
      "TS2322 resolve-interface.ts Type 'Clock' is not assignable to type 'number'.",
    ]);
  }, TEST_TIMEOUT);

  it('L1b-P5 a closed container resolves a class token with the same inference', () => {
    const found = diagnosticsOf(['resolve-closed.ts']);
    expect(found.filter((line) => line.includes('.greet') || line.startsWith('TS2571'))).toEqual([]);
    expect(found.map((line) => line.replace(/:\d+:\d+/, ''))).toEqual([
      "TS2322 resolve-closed.ts Type 'Greeter' is not assignable to type 'number'.",
    ]);
  }, TEST_TIMEOUT);

  it('L1b-P6 a useProperty token infers the property value on the transformed program', () => {
    const found = diagnosticsOf(['resolve-property.ts']);
    expect(found.filter((line) => line.includes('.toFixed') || line.startsWith('TS2571'))).toEqual([]);
    expect(found.map((line) => line.replace(/:\d+:\d+/, ''))).toEqual([
      "TS2322 resolve-property.ts Type 'number' is not assignable to type 'string'.",
    ]);
  }, TEST_TIMEOUT);

  it('T23-S4 a project with the tsc --init options compiles a container of each shape, full and minimal', () => {
    initDir = realpathSync(mkdtempSync(path.join(tmpdir(), 't23-init-')));
    mkdirSync(path.join(initDir, 'node_modules', '@djodjonx'), { recursive: true });
    symlinkSync(path.join(REPO, 'packages/neosyringe'), path.join(initDir, 'node_modules', '@djodjonx', 'neosyringe'), 'junction');
    writeFileSync(path.join(initDir, 'package.json'), JSON.stringify({ type: 'module' }));
    // The options `tsc --init` writes on TypeScript 5.9.3 (node_modules/typescript/lib/_tsc.js generateTSConfig), plus the transformer entry.
    writeFileSync(path.join(initDir, 'tsconfig.json'), JSON.stringify({
      compilerOptions: {
        module: 'nodenext',
        target: 'esnext',
        types: [],
        sourceMap: true,
        declaration: true,
        declarationMap: true,
        noUncheckedIndexedAccess: true,
        exactOptionalPropertyTypes: true,
        strict: true,
        jsx: 'react-jsx',
        verbatimModuleSyntax: true,
        isolatedModules: true,
        noUncheckedSideEffectImports: true,
        moduleDetection: 'force',
        skipLibCheck: true,
        plugins: [{ transform: '@djodjonx/neosyringe-plugin/transformer', transformProgram: true, testOverrides: true, observation: true }],
      },
      include: ['src'],
    }));
    mkdirSync(path.join(initDir, 'src'));
    const previous = process.cwd();
    process.chdir(initDir);
    try {
      for (const profile of ['full', 'minimal'] as const) {
        const name = `${profile}.ts`;
        writeFileSync(path.join(initDir, 'src', name), initShapeFile(profile));
        const configPath = path.join(initDir, 'tsconfig.json');
        const config = ts.readConfigFile(configPath, ts.sys.readFile);
        const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, initDir, undefined, configPath);
        const program = ts.createProgram([path.join(initDir, 'src', name)], parsed.options);
        const transformed = neoSyringeTransformer(program, undefined, { testOverrides: true, observation: true }, extras);
        const found: string[] = [];
        for (const diagnostic of ts.getPreEmitDiagnostics(transformed)) {
          const file = diagnostic.file;
          if (!file || file.fileName.includes('node_modules') || !file.fileName.startsWith(initDir.replace(/\\/g, '/') + '/')) continue;
          const position = file.getLineAndCharacterOfPosition(diagnostic.start ?? 0);
          const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ');
          found.push(`TS${diagnostic.code} ${path.basename(file.fileName)}:${position.line + 1}:${position.character + 1} ${message}`);
        }
        expect(found, profile).toEqual([]);
      }
    } finally {
      process.chdir(previous);
    }
  }, TEST_TIMEOUT);
});
