import { createRequire } from 'node:module';
import * as ts from 'typescript';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Analyzer, formatDiagnostic, toActionableDiagnostic } from '../../src/analyzer/index';
import { createClassicBinding } from '../../src/bindings/typescript-classic';
import { createNativeBinding, type NativeBinding } from '../../src/bindings/typescript-native';
import type { CompilerBinding, ProgramView } from '../../src/compiler';
import { containerFile, removeProjects, writeProject } from '../helpers/unresolvedProject';

// #589: a generic class is a provider of a generic interface. Acceptance line -> test: A5, A6, A7, A8, A11, A13, A14.
// Every source is a real project read by the real analyzer, by the check (`extractAllErrors`) and by the graph build (`extract`).

const TIMEOUT = 180_000;

let native: NativeBinding;
beforeAll(async () => {
  const [sync, ast, is, fs] = await Promise.all([
    import('typescript-native/sync'),
    import('typescript-native/ast'),
    import('typescript-native/ast/is'),
    import('typescript-native/fs'),
  ]);
  const { version } = createRequire(import.meta.url)('typescript-native/package.json') as { version: string };
  native = createNativeBinding({ sync, ast, is, fs, version });
});
afterAll(() => native.close());

const opened: ProgramView[] = [];
afterEach(() => {
  for (const view of opened.splice(0)) view.close();
  removeProjects();
});

const DECLARATIONS = [
  'export interface User { id: string; name: string }',
  'export interface Order { id: string; total: number }',
  'export interface Repo<T> { find(id: string): T }',
  'export interface Pair<A, B> { first(): A; second(): B }',
  'export interface Ent<T> { same(other: T): boolean }',
  'export interface Named<T> { key(): T }',
];

interface Program {
  /** The declarations of the case, one per line, after the shared ones. */
  declarations: readonly string[];
  token: string;
  provider: string;
}

/** A refusal: the class as the message names it, the token, and what follows the sentence. `undefined`: the program is accepted. */
interface Refusal {
  provider: string;
  detail?: string;
}

interface Case extends Program {
  name: string;
  refused?: Refusal;
}

const registrationOf = (program: Program): string => `{ token: useInterface<${program.token}>(), provider: ${program.provider} }`;

function projectOf(program: Program): { root: string; line: number } {
  const source = containerFile([...DECLARATIONS, ...program.declarations], [registrationOf(program)]);
  const line = source.split('\n').findIndex((text) => text.includes(registrationOf(program))) + 1;
  return { root: writeProject({ 'src/container.ts': source }), line };
}

/** The errors of the two readers, each as its text: position, code and message. */
function read(binding: CompilerBinding, root: string): { check: string[]; build: string[] } {
  const view = binding.openView(binding.resolveProject({ cwd: root }));
  opened.push(view);
  const analyzer = (): Analyzer => new Analyzer(view, { root, validation: 'strict' });
  const text = (errors: readonly Parameters<typeof toActionableDiagnostic>[0][]): string[] =>
    errors.map((error) => formatDiagnostic(toActionableDiagnostic(error, { root })));
  return { check: text(analyzer().extractAllErrors()), build: text(analyzer().extract().errors ?? []) };
}

const FIX = 'Fix: Give the token a provider that has every member of its type, or register the provider under a token of its own type.';

/** The whole diagnostic of the case, or nothing when it is accepted. */
function expectedOf(program: Case, line: number): string[] {
  if (!program.refused) return [];
  const { provider, detail = '' } = program.refused;
  return [
    `src/container.ts:${line}:5 error type-mismatch\nType mismatch: Provider '${provider}' is not assignable to token type '${program.token}'.${detail}\n${FIX}`,
  ];
}

function expectCases(cases: readonly Case[], binding: CompilerBinding = createClassicBinding(ts)): void {
  for (const program of cases) {
    const { root, line } = projectOf(program);
    const expected = expectedOf(program, line);
    expect(read(binding, root), program.name).toEqual({ check: expected, build: expected });
  }
}

const LACK = 'export class Lack<T> { other(): void {} }';
const FITS = 'export class Fits<T> implements Repo<T> { find(id: string): T { return null as never } }';

const MISSING_MEMBER: Case[] = [
  {
    name: 'a member is missing',
    declarations: [LACK],
    token: 'Repo<User>',
    provider: 'Lack',
    refused: { provider: 'Lack<T>', detail: " Missing member: 'find'." },
  },
  {
    name: 'the class that names the interface lacks a member',
    declarations: ['export class Half<T> implements Pair<T, T> { first(): T { return null as never } }'],
    token: 'Pair<User, User>',
    provider: 'Half',
    refused: { provider: 'Half<T>', detail: " Missing member: 'second'." },
  },
];

const ARRAY_FOR_VALUE: Case[] = [
  {
    name: 'an array where a value is wanted',
    declarations: ['export class Arr<T> implements Repo<T[]> { find(id: string): T[] { return [] } }'],
    token: 'Repo<User>',
    provider: 'Arr',
    refused: { provider: 'Arr<T>', detail: " Incompatible member: 'find'." },
  },
  { name: 'the fitting class', declarations: [FITS], token: 'Repo<User>', provider: 'Fits' },
];

const TOTALLED = 'export class Totalled<T extends { total: number }> implements Repo<T> { find(id: string): T { return null as never } }';
const BASE = 'export class Base<T> implements Repo<T> { find(id: string): T { return null as never } }';
const HEIR = 'export class Heir<U extends { total: number }> extends Base<U> {}';
const DEEP = 'export interface Deep<T> extends Repo<T> {}';
const THROUGH = 'export class Through<T extends { total: number }> implements Deep<T> { find(id: string): T { return null as never } }';
const ENT = 'export class Entity implements Ent<Entity> { same(other: Entity): boolean { return true } }';
const SELF = 'export class Self<T extends Ent<T>> implements Repo<T> { find(id: string): T { return null as never } }';
const KEYED = 'export class Keyed<T, K extends keyof T> implements Pair<T, K> { first(): T { return null as never } second(): K { return null as never } }';

const CONSTRAINTS: Case[] = [
  { name: 'outside the constraint', declarations: [TOTALLED], token: 'Repo<User>', provider: 'Totalled', refused: { provider: 'Totalled<T>' } },
  { name: 'inside the constraint', declarations: [TOTALLED], token: 'Repo<Order>', provider: 'Totalled' },
  { name: 'inherited, outside', declarations: [BASE, HEIR], token: 'Repo<User>', provider: 'Heir', refused: { provider: 'Heir<U>' } },
  { name: 'inherited, inside', declarations: [BASE, HEIR], token: 'Repo<Order>', provider: 'Heir' },
  { name: 'through an interface, outside', declarations: [DEEP, THROUGH], token: 'Repo<User>', provider: 'Through', refused: { provider: 'Through<T>' } },
  { name: 'through an interface, inside', declarations: [DEEP, THROUGH], token: 'Repo<Order>', provider: 'Through' },
  { name: 'a constraint naming its own parameter', declarations: [ENT, SELF], token: 'Repo<Entity>', provider: 'Self' },
  { name: 'a constraint naming another parameter', declarations: [KEYED], token: "Pair<User, 'name'>", provider: 'Keyed' },
];

const USERS = 'export type Users = Repo<User>;';
const SAME = 'export type Same<T> = Repo<T>;';
const ALIASED = 'export class Aliased<T extends { total: number }> implements Same<T> { find(id: string): T { return null as never } }';
const SHAPE = 'export type Shape<T> = { find(id: string): T };';
const AGAIN = 'export type Again<T> = Shape<T>;';
const SHAPED = 'export class Shaped<T extends { total: number }> implements Shape<T> { find(id: string): T { return null as never } }';

const ALIASED_CONSTRAINTS: Case[] = [
  { name: 'an alias of the form', declarations: [TOTALLED, USERS], token: 'Users', provider: 'Totalled', refused: { provider: 'Totalled<T>' } },
  { name: 'a generic alias, outside', declarations: [TOTALLED, SAME], token: 'Same<User>', provider: 'Totalled', refused: { provider: 'Totalled<T>' } },
  { name: 'a generic alias, inside', declarations: [TOTALLED, SAME], token: 'Same<Order>', provider: 'Totalled' },
  { name: 'implements through an alias', declarations: [SAME, ALIASED], token: 'Repo<User>', provider: 'Aliased', refused: { provider: 'Aliased<T>' } },
  { name: 'an object type, outside', declarations: [SHAPE, SHAPED], token: 'Shape<User>', provider: 'Shaped', refused: { provider: 'Shaped<T>' } },
  { name: 'an object type, inside', declarations: [SHAPE, SHAPED], token: 'Shape<Order>', provider: 'Shaped' },
  {
    name: 'implements through an alias of an object type',
    declarations: [SHAPE, AGAIN, 'export class Twin<T extends { total: number }> implements Again<T> { find(id: string): T { return null as never } }'],
    token: 'Shape<User>',
    provider: 'Twin',
    refused: { provider: 'Twin<T>' },
  },
];

// A member that reads its parameter with `keyof` or a condition says nothing with `any`: the class is held to what it writes.
const FIELDS = 'export interface Fields<T> { fields(): (keyof T)[] }';
const LISTED = 'export class Listed<T> implements Fields<T> { fields(): (keyof T)[] { return [] } }';

const KEPT_WORD: Case[] = [
  { name: 'keyof returned', declarations: [FIELDS, LISTED], token: 'Fields<User>', provider: 'Listed' },
  {
    name: 'keyof held',
    declarations: ['export interface Key<T> { key: keyof T }', 'export class Held<T> implements Key<T> { key!: keyof T }'],
    token: 'Key<User>',
    provider: 'Held',
  },
  {
    name: 'keyof filtered',
    declarations: [
      'export interface Names<T> { name(): Extract<keyof T, string> }',
      'export class Text<T> implements Names<T> { name(): Extract<keyof T, string> { return null as never } }',
    ],
    token: 'Names<User>',
    provider: 'Text',
  },
  {
    name: 'a condition',
    declarations: [
      'export interface Rank<T> { rank(): T extends string ? 1 : 2 }',
      'export class Ranked<T> implements Rank<T> { rank(): T extends string ? 1 : 2 { return null as never } }',
    ],
    token: 'Rank<User>',
    provider: 'Ranked',
  },
  {
    name: 'inherited, through an interface',
    declarations: [FIELDS, 'export interface Wide<T> extends Fields<T> {}', 'export class Low<T> implements Wide<T> { fields(): (keyof T)[] { return [] } }', 'export class Up<U> extends Low<U> {}'],
    token: 'Fields<User>',
    provider: 'Up',
  },
  {
    name: 'outside the constraint',
    declarations: [FIELDS, 'export class Sums<T extends { total: number }> implements Fields<T> { fields(): (keyof T)[] { return [] } }'],
    token: 'Fields<User>',
    provider: 'Sums',
    refused: { provider: 'Sums<T>' },
  },
  {
    name: 'a member it writes and lacks',
    declarations: [FIELDS, 'export class Liar<T> implements Fields<T> {}'],
    token: 'Fields<User>',
    provider: 'Liar',
    refused: { provider: 'Liar<T>', detail: " Missing member: 'fields'." },
  },
  {
    name: 'an argument of its own beside its parameter',
    declarations: [
      'export interface At<K, T> { at(key: K): (keyof T)[] }',
      'export class Text<T> implements At<string, T> { at(key: string): (keyof T)[] { return [] } }',
    ],
    token: 'At<number, User>',
    provider: 'Text',
    refused: { provider: 'Text<T>', detail: " Incompatible member: 'at'." },
  },
];

const UNNAMED: Case[] = [
  {
    name: 'a class that does not name the interface',
    declarations: ['export class Loose<T extends { total: number }> { find(id: string): T { return null as never } }'],
    token: 'Repo<User>',
    provider: 'Loose',
  },
];

const TWICE = 'export class Twice<T> implements Pair<T, T> { first(): T { return null as never } second(): T { return null as never } }';

const BOUND_TWICE: Case[] = [
  { name: 'two arguments that do not agree', declarations: [TWICE], token: 'Pair<User, Order>', provider: 'Twice', refused: { provider: 'Twice<T>' } },
  { name: 'the same argument twice', declarations: [TWICE], token: 'Pair<User, User>', provider: 'Twice' },
  {
    name: 'an alias of two that do not agree',
    declarations: [TWICE, 'export type Crossed = Pair<User, Order>;'],
    token: 'Crossed',
    provider: 'Twice',
    refused: { provider: 'Twice<T>' },
  },
  { name: 'an alias of the same twice', declarations: [TWICE, 'export type Even = Pair<User, User>;'], token: 'Even', provider: 'Twice' },
];

const MADE = 'export function make<T>() { return class Made implements Repo<T> { find(id: string): T { return null as never } }; }';

/** The arguments of the class are fixed by the value the registration names. */
const FIXED: (Case & { accepted: boolean })[] = [
  { name: 'M<Order>', declarations: [FITS, 'const OrderFits = Fits<Order>;'], token: 'Repo<User>', provider: 'OrderFits', accepted: false },
  { name: 'M<User>', declarations: [FITS, 'const UserFits = Fits<User>;'], token: 'Repo<User>', provider: 'UserFits', accepted: true },
  { name: 'make<Order>()', declarations: [MADE, 'const MadeOrder = make<Order>();'], token: 'Repo<User>', provider: 'MadeOrder', accepted: false },
  { name: 'make<User>()', declarations: [MADE, 'const MadeUser = make<User>();'], token: 'Repo<User>', provider: 'MadeUser', accepted: true },
  { name: 'bare M', declarations: [FITS], token: 'Repo<User>', provider: 'Fits', accepted: true },
];

/** The graph build alone: the check reads the declared type of a const and does not judge it. No member is named. */
function expectFixed(binding: CompilerBinding = createClassicBinding(ts)): void {
  for (const program of FIXED) {
    const { build } = read(binding, projectOf(program).root);
    const refusals = build.map((error) => error.split('\n').slice(1).join('\n'));
    const sentence = /^Type mismatch: Provider '[^']+' is not assignable to token type 'Repo<User>'\.\nFix: [^\n]+$/;
    expect(refusals, program.name).toEqual(program.accepted ? [] : [expect.stringMatching(sentence)]);
  }
}

describe('a generic class for a generic interface', { timeout: TIMEOUT }, () => {
  it('a missing member is refused and named', () => {
    expectCases(MISSING_MEMBER);
  });

  it('an array for a value is refused', () => {
    expectCases(ARRAY_FOR_VALUE);
  });

  it('a named interface checks constraints', () => {
    expectCases(CONSTRAINTS);
  });

  it('a type alias hides no constraint', () => {
    expectCases(ALIASED_CONSTRAINTS);
  });

  it('a class is held to the interface it names', () => {
    expectCases(KEPT_WORD);
  });

  it('an unnamed shape is accepted', () => {
    expectCases(UNNAMED);
  });

  it('bound twice must agree', () => {
    expectCases(BOUND_TWICE);
  });

  it('fixed arguments unchanged', () => {
    expectFixed();
  });

  it('both bindings agree on generic classes', () => {
    const cases = [...MISSING_MEMBER, ...ARRAY_FOR_VALUE, ...CONSTRAINTS, ...ALIASED_CONSTRAINTS, ...KEPT_WORD, ...BOUND_TWICE];
    for (const binding of [createClassicBinding(ts), native]) {
      expectCases(cases, binding);
      expectFixed(binding);
    }
  });
});
