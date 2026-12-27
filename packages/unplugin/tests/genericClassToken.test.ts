import { mkdirSync, symlinkSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { answerOf, checkOf, monorepo, workspace } from './helpers/check-and-run';

/**
 * A class with type parameters used as a token stands for the class written with no type argument. The check and the build read the
 * same project; the bundle is run.
 */

const SLOW = 60_000;

const HEADER = `import { defineBuilderConfig, definePartialConfig, useInterface } from '@djodjonx/neosyringe';\n`;

afterEach(() => workspace.release());

/** What the check reports and what the bundle answers for one `src/main.ts`. */
async function read(main: string): Promise<{ check: string[]; answer: unknown }> {
  const app = monorepo({ 'src/main.ts': `${HEADER}${main}` }, {});
  return { check: checkOf(app), answer: await answerOf(app, 'esbuild') };
}

/** `box: Box` of a holder registered beside `Box`: `true` when it is the registered one. */
const holderOf = (declaration: string, parameter = 'Box'): string => `${declaration}
class Holder { constructor(readonly box: ${parameter}) {} }
const container = defineBuilderConfig({ injections: [{ token: Box }, { token: Holder }] });
export const answer = container.resolve(Holder).box === container.resolve(Box);
void [definePartialConfig, useInterface];
`;

/** `@types/node` in the node_modules of the app, as a project on Node has it: the one Vite is installed with. */
function linkNodeTypes(app: string): void {
  const vite = createRequire(createRequire(import.meta.url).resolve('vite/package.json'));
  mkdirSync(path.join(app, 'node_modules/@types'), { recursive: true });
  symlinkSync(path.dirname(vite.resolve('@types/node/package.json')), path.join(app, 'node_modules/@types/node'), 'junction');
}

describe('a class with type parameters used as a token', { timeout: SLOW }, () => {
  it.each([
    ['a primitive default', 'class Box<T = number> { value?: T }', 'Box'],
    ['the default written in full', 'class Box<T = number> { value?: T }', 'Box<number>'],
    ['an unknown default', 'class Box<T = unknown> { value?: T }', 'Box'],
    ['an any default', 'class Box<T = any> { value?: T }', 'Box'],
    ['a function default', 'class Box<T = (event: string) => void> { value?: T }', 'Box'],
    ['a default made of another parameter', 'class Box<T = string, U = T[]> { value?: T; list?: U }', 'Box'],
    ['a type literal default', 'type Env = {}; class Box<T extends object = Env, P extends string = "/"> { value?: T; path?: P }', 'Box'],
  ])('a parameter of its type takes it: %s', async (_name, declaration, parameter) => {
    expect(await read(holderOf(declaration, parameter))).toEqual({ check: [], answer: true });
  });

  it('a class of the platform with a type parameter is taken too', async () => {
    const main = `import { EventEmitter } from './events';
class Holder { constructor(readonly bus: EventEmitter) {} }
const container = defineBuilderConfig({ injections: [{ token: EventEmitter, useFactory: true, dependencies: [], provider: () => new EventEmitter() }, { token: Holder }] });
export const answer = container.resolve(Holder).bus === container.resolve(EventEmitter);
void [definePartialConfig, useInterface];
`;
    const events = `type EventMap<T> = Record<keyof T, any[]> | [never];
declare class EventEmitter<T extends EventMap<T> = [never]> { emit(name: string): boolean; private readonly map?: T }
interface EventEmitter<T extends EventMap<T> = [never]> { readonly brand?: T }
export { EventEmitter };
`;
    const app = monorepo({
      'src/main.ts': `import { defineBuilderConfig, definePartialConfig, useInterface } from '@djodjonx/neosyringe';\n${main}`,
      'src/events.d.ts': events,
      'src/events.js': 'export class EventEmitter { emit() { return true; } }\n',
    }, {});
    expect({ check: checkOf(app), answer: await answerOf(app, 'esbuild') }).toEqual({ check: [], answer: true });
  });

  it('a Node event emitter, whose class has a type parameter, is taken too', async () => {
    const app = monorepo({
      'src/main.ts': `/// <reference types="node" />
import { defineBuilderConfig } from '@djodjonx/neosyringe';
import { EventEmitter } from 'node:events';
class Holder { constructor(readonly bus: EventEmitter) {} }
const container = defineBuilderConfig({ injections: [{ token: EventEmitter, useFactory: true, dependencies: [], provider: () => new EventEmitter() }, { token: Holder }] });
export const answer = container.resolve(Holder).bus === container.resolve(EventEmitter);
`,
    }, {});
    linkNodeTypes(app);
    expect({ check: checkOf(app), answer: await answerOf(app, 'esbuild') }).toEqual({ check: [], answer: true });
  });

  it('a registration of useInterface<Box>() with the class itself is taken by a parameter of its type', async () => {
    const { check, answer } = await read(`class Box<T = number> { value?: T }
class Holder { constructor(readonly box: Box) {} }
const container = defineBuilderConfig({ injections: [{ token: useInterface<Box>(), provider: Box }, { token: Holder }] });
export const answer = container.resolve(Holder).box === container.resolve(useInterface<Box>());
void definePartialConfig;
`);
    expect({ check, answer }).toEqual({ check: [], answer: true });
  });

  it('Box and useInterface<Box>() in one container are the same token twice', async () => {
    const { check } = await read(`class Box<T = number> { value?: T }
export const container = defineBuilderConfig({ injections: [{ token: Box }, { token: useInterface<Box>(), provider: Box }] });
void definePartialConfig;
`);
    expect(check).toHaveLength(1);
    expect(check[0]).toMatch(/^src\/main\.ts:3:\d+ error NEO_DUPLICATE_PROVIDER\n/);
  });

  it('a consumer in a partial takes the class its container registers', async () => {
    expect(await read(`class Box<T = number> { value?: T }
class Holder { constructor(readonly box: Box) {} }
const partial = definePartialConfig({ expects: [Box], injections: [{ token: Holder }] });
const container = defineBuilderConfig({ extends: [partial], injections: [{ token: Box }] });
export const answer = container.resolve(Holder).box === container.resolve(Box);
void useInterface;
`)).toEqual({ check: [], answer: true });
  });

  const REPO = `class User { name = 'ada' }
class Repo<T> { items: T[] = [] }
class UserRepo extends Repo<User> {}
class Service { constructor(readonly repo: Repo<User>) {} }
`;
  const wrongRepo = `${REPO}const container = defineBuilderConfig({ injections: [{ token: Repo }, { token: Service }] });
export const answer = container.resolve(Service);
void [definePartialConfig, useInterface, UserRepo];
`;

  it('a parameter with other type arguments is refused, and the message names its own token', async () => {
    const { check, answer } = await read(wrongRepo);
    const text = `Missing injection: 'Repo<User>' required by 'Service' is not registered in this builder nor its parents/extends. `
      + `'Repo' is registered, and a class token stands for the class with no type argument: 'Repo<User>' is another token`;
    const fix = 'Fix: Register useInterface<Repo<User>>() with its own provider';
    expect(check).toHaveLength(1);
    expect(check[0]).toContain(text);
    expect(check[0]).toContain(fix);
    expect(answer).toContain(text);
    expect(answer).toContain(fix);
  });

  it('a dependency list that takes other type arguments gets the same message', async () => {
    const { check } = await read(`${REPO}export const container = defineBuilderConfig({ injections: [
  { token: Repo },
  { token: Service, useFactory: true, provider: (repo) => new Service(repo), dependencies: [useInterface<Repo<User>>()] },
] });
void [definePartialConfig, UserRepo];
`);
    expect(check).toHaveLength(1);
    expect(check[0]).toContain(`'Repo' is registered, and a class token stands for the class with no type argument: 'Repo<User>' is another token`);
    expect(check[0]).toContain('Fix: Register useInterface<Repo<User>>() with its own provider');
  });

  it.each(['UserRepo', 'Repo'])('the fix works: useInterface<Repo<User>>() with its own provider, %s', async (provider) => {
    const refused = (await read(wrongRepo)).check.join('\n');
    expect(refused).toContain(`'Repo<User>' is another token`);
    expect(refused).toContain('Fix: Register useInterface<Repo<User>>()');
    expect(await read(`${REPO}const container = defineBuilderConfig({ injections: [{ token: Repo }, { token: useInterface<Repo<User>>(), provider: ${provider} }, { token: Service }] });
const { repo } = container.resolve(Service);
export const answer = repo instanceof ${provider} && repo !== container.resolve(Repo);
void [definePartialConfig, UserRepo];
`)).toEqual({ check: [], answer: true });
  });

  it('a class made for one type argument is no provider of another one', async () => {
    const { check } = await read(`${REPO}class Order { total = 1 }
export const container = defineBuilderConfig({ injections: [{ token: useInterface<Repo<Order>>(), provider: UserRepo }] });
void [definePartialConfig, Service];
`);
    expect(check).toHaveLength(1);
    expect(check[0]).toContain("Type mismatch: Provider 'UserRepo' is not assignable to token type 'Repo<Order>'");
  });

  const CLASS_ENTRY = '{ token: Box }';
  const INTERFACE_ENTRY = '{ token: useInterface<Box>(), provider: Box }';
  const INTERFACE = 'useInterface<Box>()';
  const BOX = 'class Box<T = number> { value?: T }\n';

  /** The program builds and its `answer` is `true`: the instance read is the registered one. */
  async function answers(main: string): Promise<void> {
    expect(await read(`${BOX}${main}void [definePartialConfig, useInterface];\n`)).toEqual({ check: [], answer: true });
  }

  /** The registration, the spelling it writes and the other one. */
  const SPELLINGS = [
    ['useInterface<Box>() over the class', CLASS_ENTRY, 'Box', INTERFACE],
    ['the class over useInterface<Box>()', INTERFACE_ENTRY, INTERFACE, 'Box'],
  ] as const;

  it.each(SPELLINGS.flatMap(([name, entry, own, other]) => [
    [`resolve, ${name}`, entry, `container.resolve(${other}) === container.resolve(${own})`],
    [`resolveMany, ${name}`, entry, `container.resolveMany([${other}])[0] === container.resolve(${own})`],
    [`resolveAll, ${name}`, entry.replace(' }', ', multi: true }'), `same(container.resolveAll(${other}), container.resolveAll(${own}))`],
  ]))('read in the other spelling: %s', async (_name, entry, answer) => {
    await answers(`const same = (left: unknown[], right: unknown[]) => left.length === 1 && left[0] instanceof Box && left[0] === right[0];
const container = defineBuilderConfig({ injections: [${entry}] });
export const answer = ${answer};
`);
  });

  it.each(SPELLINGS.flatMap(([name, entry, own, other]) => [
    [`of a partial, ${name}`, `const part = definePartialConfig({ injections: [${entry}] });
const container = defineBuilderConfig({ extends: [part] });
`, own, other],
    [`of a parent container, ${name}`, `const parent = defineBuilderConfig({ injections: [${entry}] });
const container = defineBuilderConfig({ useContainer: parent });
`, own, other],
    [`of a closed parent's root, ${name}`, `const parent = defineBuilderConfig({ optimization: { mode: 'closed', roots: [${own}] }, injections: [${entry}] });
const container = defineBuilderConfig({ useContainer: parent });
`, own, other],
    // A scope input is declared by `useInterface<T>()` only.
    // The class of a scope input is answered when a factory of the template reads it (#574).
    ...(own === INTERFACE ? [[`of a scope input, ${name}`, `class Uses {}
const root = defineBuilderConfig({ scopeInputs: [${own}], injections: [{ token: Uses, scoped: true, useFactory: true, dependencies: [${other}], provider: () => new Uses() }] });
const container = root.createScope({ values: [{ token: ${own}, useValue: new Box() }] });
`, own, other] as const] : []),
  ]))('other spelling reads the registration %s', async (_name, containers, own, other) => {
    await answers(`${containers}export const answer = container.resolve(${other}) === container.resolve(${own}) && container.resolve(${other}) instanceof Box;\n`);
  });

  /** A factory `Holder` that lists `listed` and calls `call` on its context, over the registration `entry`. */
  const holderFactory = (entry: string, listed: string, call: string, held: string): string => `class Holder { constructor(readonly box: unknown) {} }
const container = defineBuilderConfig({ injections: [${entry}, { token: Holder, useFactory: true, dependencies: [${listed}], provider: (k) => new Holder(${call}) }] });
export const answer = container.resolve(Holder).box instanceof Box && container.resolve(Holder).box === ${held};
`;

  it.each(SPELLINGS)('dependency in the other spelling: %s', async (_name, entry, own, other) => {
    await answers(holderFactory(entry, other, `k.resolve(${other})`, `container.resolve(${own})`));
  });

  it('dependency no resolve names', async () => {
    // The file of the partial writes the class in `dependencies` only: no `resolve`, no `useInterface`.
    const app = monorepo({
      'src/main.ts': `${HEADER}import { Box, Holder, part } from './h';
const container = defineBuilderConfig({ extends: [part], injections: [{ token: useInterface<Box>(), provider: Box }] });
export const answer = container.resolve(Holder).box === container.resolve(useInterface<Box>());
`,
      'src/h.ts': `import { definePartialConfig } from '@djodjonx/neosyringe';
import { first } from './first';
export class Box<T = number> { value?: T }
export class Holder { constructor(readonly box: unknown) {} }
export const part = definePartialConfig({ expects: [Box], injections: [{ token: Holder, useFactory: true, dependencies: [Box], provider: (k) => new Holder(first(k, [Box])) }] });
`,
      'src/first.ts': 'export const first = (k: any, list: any[]) => k.resolve(list[0]);\n',
    }, {});

    expect({ check: checkOf(app), answer: await answerOf(app, 'esbuild') }).toEqual({ check: [], answer: true });
  });

  it.each([
    ['resolve of useInterface<Box>()', CLASS_ENTRY, 'Box', `k.resolve(${INTERFACE})`, 'container.resolve(Box)'],
    ['resolve of the class', INTERFACE_ENTRY, INTERFACE, 'k.resolve(Box)', `container.resolve(${INTERFACE})`],
    ['resolveMany of useInterface<Box>()', CLASS_ENTRY, 'Box', `k.resolveMany([${INTERFACE}])[0]`, 'container.resolve(Box)'],
    ['resolveMany of the class', INTERFACE_ENTRY, INTERFACE, 'k.resolveMany([Box])[0]', `container.resolve(${INTERFACE})`],
    ['resolveAll of useInterface<Box>()', '{ token: Box, multi: true }', '{ all: Box }', `k.resolveAll(${INTERFACE})[0]`, 'container.resolveAll(Box)[0]'],
    ['resolveAll of the class', `{ token: ${INTERFACE}, provider: Box, multi: true }`, `{ all: ${INTERFACE} }`, 'k.resolveAll(Box)[0]', `container.resolveAll(${INTERFACE})[0]`],
  ])('context call in the other spelling: %s', async (_name, entry, listed, call, held) => {
    await answers(holderFactory(entry, listed, call, held));
  });

  it('context call in a partial file', async () => {
    // The class is not exported: the file of the factory cannot say how the container of another file may name it.
    const app = monorepo({
      'src/main.ts': `${HEADER}import { Holder, Second, part } from './h';
const container = defineBuilderConfig({ extends: [part] });
export const answer = container.resolve(Holder).box === container.resolve(Second).box;
`,
      'src/h.ts': `${HEADER}class Box<T = number> { value?: T }
export class Holder { constructor(readonly box: unknown) {} }
export class Second { constructor(readonly box: Box) {} }
export const part = definePartialConfig({ injections: [{ token: Box }, { token: Second }, { token: Holder, useFactory: true, dependencies: [useInterface<Box>()], provider: (k) => new Holder(k.resolve(Box)) }] });
void defineBuilderConfig;
`,
    }, {});

    expect({ check: checkOf(app), answer: await answerOf(app, 'esbuild') }).toEqual({ check: [], answer: true });
  });

  const NOT_NAMED = "'Box' is registered by useInterface<Box>(), and the class Box is written here";
  const WRITE_INTERFACE = 'Fix: Write useInterface<T>() here, as the registration does: the container does not read the class or cannot name it. '
    + 'A class it can name is also read from the dependencies of a factory.';
  const BOX_ENTRY = `{ token: ${INTERFACE}, provider: Box }`;
  const HOLDER = 'export class Holder { constructor(readonly box: unknown) {} }\n';

  it.each([
    ['not exported, a dependency', 'NEO_MISSING_PROVIDER', NOT_NAMED, `class Box<T = number> { value?: T }
${HOLDER}export const part = definePartialConfig({ injections: [${BOX_ENTRY}, { token: Holder, useFactory: true, dependencies: [Box], provider: () => new Holder(1) }] });
export const read = (_container: unknown) => true;
`],
    ['not exported, a context call', 'NEO_UNDECLARED_FACTORY_DEP', "factory 'Holder' resolves 'Box', which dependencies lists as useInterface<Box>()", `class Box<T = number> { value?: T }
${HOLDER}export const part = definePartialConfig({ injections: [${BOX_ENTRY}, { token: Holder, useFactory: true, dependencies: [${INTERFACE}], provider: (k) => new Holder(k.resolve(Box)) }] });
export const read = (_container: unknown) => true;
`],
    ['declare class', 'NEO_MISSING_PROVIDER', NOT_NAMED, `import type { container } from './main';
export declare class Box<T = number> { value?: T }
export const part = definePartialConfig({ injections: [{ token: ${INTERFACE}, useFactory: true, dependencies: [], provider: () => ({}) }] });
export const read = (c: typeof container) => c.resolve(Box);
`],
    ['export type', 'NEO_MISSING_PROVIDER', NOT_NAMED, `import type { container } from './main';
class Box<T = number> { value?: T }
export type { Box };
export const part = definePartialConfig({ injections: [${BOX_ENTRY}] });
export const read = (c: typeof container) => c.resolve(Box);
`],
  ])('unnameable class stays refused: %s', async (_name, code, text, partial) => {
    // `Bag`, which the container can name, is written the other way too: it answers, and only `Box` is refused.
    const app = monorepo({
      'src/main.ts': `${HEADER}import { part, read } from './h';
class Bag<T = number> { value?: T }
export const container = defineBuilderConfig({ extends: [part], injections: [{ token: useInterface<Bag>(), provider: Bag }] });
export const answer = [read(container), container.resolve(Bag)];
`,
      'src/h.ts': `${HEADER}${partial}void defineBuilderConfig;\n`,
    }, {});
    const check = checkOf(app);

    expect(check).toHaveLength(1);
    expect(check[0]).toMatch(new RegExp(`^src/h\\.ts:\\d+:\\d+ error ${code}\\n`));
    expect(check[0]).toContain(text);
    expect(check[0]).toContain(WRITE_INTERFACE);
    expect(await answerOf(app, 'esbuild')).toContain(text);
  });

  const TWO_BOXES = `class Box<T = number> { value?: T; tag = 'box' }
class A extends Box { override tag = 'a' }
class B extends Box { override tag = 'b' }
class H { constructor(readonly tags: unknown) {} }
`;
  const ONE_WAY = "'Box' is registered by the class Box and by useInterface<Box>(): write one token one way";

  it.each([
    ['multi, in one container', `const container = defineBuilderConfig({ injections: [{ token: Box, provider: A, multi: true }, { token: ${INTERFACE}, provider: B, multi: true }] });`, 6],
    ['multi, in a container and its parent', `const parent = defineBuilderConfig({ injections: [{ token: Box, provider: A, multi: true }] });
const container = defineBuilderConfig({ useContainer: parent, injections: [{ token: ${INTERFACE}, provider: B, multi: true }] });`, 7],
    ['useInterface<Box>() over the class of a parent', `const parent = defineBuilderConfig({ injections: [{ token: Box, provider: A }] });
const container = defineBuilderConfig({ useContainer: parent, injections: [{ token: ${INTERFACE}, provider: B, scoped: true }, { token: H, useFactory: true, dependencies: [Box], provider: (k) => new H(k.resolve(Box).tag) }] });`, 7],
    ['the class over useInterface<Box>() of a parent', `const parent = defineBuilderConfig({ injections: [{ token: ${INTERFACE}, provider: A }] });
const container = defineBuilderConfig({ useContainer: parent, injections: [{ token: Box, provider: B, scoped: true }, { token: H, useFactory: true, dependencies: [${INTERFACE}], provider: (k) => new H(k.resolve(${INTERFACE}).tag) }] });`, 7],
  ])('two spellings of one token are refused: %s', async (_name, containers, line) => {
    const { check, answer } = await read(`${TWO_BOXES}${containers}\nexport const answer = container;\nvoid definePartialConfig;\n`);
    expect(check).toHaveLength(1);
    expect(check[0]).toMatch(new RegExp(`^src/main\\.ts:${line}:\\d+ error NEO_DUPLICATE_PROVIDER\\n`));
    expect(check[0]).toContain(ONE_WAY);
    expect(check[0]).toContain('Fix: Write every registration of this token the same way');
    expect(answer).toContain(ONE_WAY);
  });

  it('a token overridden in the spelling of the parent is resolved by the factory', async () => {
    expect(await read(`${TWO_BOXES}const parent = defineBuilderConfig({ injections: [{ token: Box, provider: A }] });
const container = defineBuilderConfig({ useContainer: parent, injections: [{ token: Box, provider: B, scoped: true }, { token: H, useFactory: true, dependencies: [Box], provider: (k) => new H(k.resolve(Box).tag) }] });
export const answer = container.resolve(H).tags;
void [definePartialConfig, useInterface];
`)).toEqual({ check: [], answer: 'b' });
  });

  it('a class with no type parameter overridden under its interface token is left as it was', async () => {
    const { check } = await read(`class Plain {}
const parent = defineBuilderConfig({ injections: [{ token: Plain }] });
export const container = defineBuilderConfig({ useContainer: parent, injections: [{ token: useInterface<Plain>(), provider: Plain, scoped: true }] });
void definePartialConfig;
`);
    expect(check).toEqual([]);
  });
});

/** The places a container reads a registration from, the one that overrides the others first. */
const PLACES = ['builder', 'partB', 'partA', 'parent'] as const;
type Place = (typeof PLACES)[number];

interface Registration {
  place: Place;
  scoped: boolean;
}

/** Every place of a first registration with every place of a second one, each `scoped` or not. */
const PAIRS: [string, Registration, Registration][] = PLACES.flatMap((first) => PLACES.flatMap((second) => [false, true].flatMap(
  (firstScoped) => [false, true].map((secondScoped): [string, Registration, Registration] => [
    `${first}${firstScoped ? ' scoped' : ''}, then ${second}${secondScoped ? ' scoped' : ''}`,
    { place: first, scoped: firstScoped },
    { place: second, scoped: secondScoped },
  ]),
)));

/** A child of a parent, over two partials: one registration of `A` under `tokenA`, one of `B` under `tokenB`, each at its place. */
function containerOfPair(a: Registration, tokenA: string, b: Registration, tokenB: string): string {
  const at: Record<Place, string[]> = { builder: [], partB: [], partA: [], parent: [] };
  at[a.place].push(`{ token: ${tokenA}, provider: A${a.scoped ? ', scoped: true' : ''} }`);
  at[b.place].push(`{ token: ${tokenB}, provider: B${b.scoped ? ', scoped: true' : ''} }`);
  return `class Box<T = number> { value?: T; tag = 'box' }
class A extends Box { override tag = 'a' }
class B extends Box { override tag = 'b' }
const parent = defineBuilderConfig({ name: 'Parent', injections: [${at.parent.join(', ')}] });
const partA = definePartialConfig({ injections: [${at.partA.join(', ')}] });
const partB = definePartialConfig({ injections: [${at.partB.join(', ')}] });
const container = defineBuilderConfig({ name: 'Child', useContainer: parent, extends: [partA, partB], injections: [${at.builder.join(', ')}] });
export const answer = container.resolve(${tokenA}).tag;
void useInterface;
`;
}

describe('two registrations of one generic class token, from every place a container reads', { timeout: SLOW }, () => {
  it.each(PAIRS)('the class and useInterface<Box>() are refused once, at a position: %s', async (_name, a, b) => {
    const { check, answer } = await read(containerOfPair(a, 'Box', b, 'useInterface<Box>()'));
    expect(check).toHaveLength(1);
    const [position] = /^src\/main\.ts:\d+:\d+ error NEO_DUPLICATE_PROVIDER/.exec(check[0] ?? '') ?? [`no position in ${check[0]}`];
    expect(check[0]).toContain(position);
    expect(answer).toMatch(/^error: Build failed with 1 error:/);
    expect(answer).toContain(position);
  });

  it.each(PAIRS.flatMap(([name, a, b]) => ['Box', 'useInterface<Box>()'].map((token) => [token, name, a, b] as const)))(
    'both written %s are an override, or a duplicate: %s',
    async (token, _name, a, b) => {
      const { check, answer } = await read(containerOfPair(a, token, b, token));
      const higher = PLACES.indexOf(a.place) < PLACES.indexOf(b.place) ? { ...a, tag: 'a' } : { ...b, tag: 'b' };
      if (a.place !== b.place && higher.scoped) {
        expect({ check, answer }).toEqual({ check: [], answer: higher.tag });
        return;
      }
      expect(answer).toMatch(/^error: Build failed with 1 error:[\s\S]*already registered/);
    },
  );
});
