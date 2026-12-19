import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { Generator } from '../../src/generator/Generator';
import { NamePool } from '../../src/generator/index';
import { getDirectName, getFactoryName, getReadName } from '../../src/generator/FactoryEmitter';
import { HEAD, build, method, one, withBuilt, type Built } from '../helpers/e17-build';

/**
 * Issue #292. With the debug flag off, every per-service member of the generated class has a short name: valid, unique among
 * the members of its class, a function of the emission order only, and never the name of a fixed member. With the flag on the
 * names are today's. Each test first asserts that short names exist, so it is red where only readable names are written.
 */

/** A per-service member name as the flag-on build writes it. */
const READABLE = /^(create_|_neoRaw_|_direct_|_get_|_list_|__neoPolicy_|__neoRead_)/;

/** Fixed members of the class and of the shared life base that are shaped like a short name (issue #292, Existing). */
const KNOWN_FIXED = [
  '_ic', '_mock', '_obs', '_scoped', '_close', '_scope', '_state', '_initWork', '_failure', '_initRunning', '_closed', '_destroyWork', '_initJournal',
] as const;

const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

interface Cell {
  label: string;
  minimal: boolean;
  closed: boolean;
  testOverrides: boolean;
  observation: boolean;
}

const CELLS: readonly Cell[] = [false, true].flatMap((minimal) => [false, true].flatMap((closed) => [false, true].map((observed): Cell => ({
  label: `${minimal ? 'minimal' : 'full'} ${closed ? 'closed' : 'open'}${observed ? ' observed' : ''}`,
  minimal,
  closed,
  testOverrides: !minimal && observed === false,
  observation: observed,
}))));

/**
 * One container with every kind of per-service member: a class, a multi token of two contributions, a declared factory (the
 * lease and its policy statics), an async singleton, a value, a disposable, and a scope input.
 */
function graphSource(cell: Cell): string {
  const closed = cell.closed ? "optimization: { mode: 'closed', roots: [Svc, plug, Made, Closer, Waiter] }," : '';
  return `${HEAD}
interface Plug { n: number }
interface Req { id: string }
export class Dep { readonly tag = 'dep'; }
export class Svc { constructor(readonly dep: Dep) {} }
export class Made { constructor(readonly tag: string) {} }
export class Closer { closed = false; dispose(): void { this.closed = true; } }
export class Waiter { constructor(readonly ready: boolean) {} }
const plug = useInterface<Plug>();
const req = useInterface<Req>();
export const box = defineBuilderConfig({
  name: 'Short',
  runtime: { profile: '${cell.minimal ? 'minimal' : 'full'}' },
  ${closed}
  scopeInputs: [req],
  injections: [
    { token: Dep },
    { token: Svc },
    { token: plug, multi: true, useFactory: true, dependencies: [], provider: () => ({ n: 1 }) },
    { token: plug, multi: true, useFactory: true, dependencies: [Dep], provider: (ctx) => ({ n: ctx.resolve(Dep).tag.length }) },
    { token: Made, useFactory: true, dependencies: [Dep], provider: (ctx) => new Made(ctx.resolve(Dep).tag) },
    { token: Closer },
    { token: Waiter, useFactory: true, dependencies: [], provider: async () => new Waiter(true) },
  ],
});
`;
}

/** The text the same graph gives with the flag on, for the names of the fixed members. */
function flagOn(built: Built, cell: Pick<Cell, 'testOverrides' | 'observation'>): string {
  const graph = built.graphs[0];
  if (graph === undefined) throw new Error('no graph');
  return new Generator(graph, { directSymbolNames: true, debugHelpers: true, testOverrides: cell.testOverrides, emitter: 'optimized', provenance: { names: new NamePool([]) }, observation: cell.observation === true }).generate();
}

/** The members the flag-off text writes that no fixed member of the flag-on text or of the known list accounts for. */
function perServiceOf(off: readonly string[], on: readonly string[]): string[] {
  const fixed = new Set([...on.filter((name) => !READABLE.test(name)), ...KNOWN_FIXED]);
  return off.filter((name) => !fixed.has(name));
}

/** The member names of every container class of `code`, overloads once. Statics and fields included. */
function memberNames(code: string): string[] {
  const file = ts.createSourceFile('generated.ts', code, ts.ScriptTarget.ES2022, true);
  const names: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isClassDeclaration(node) && node.name?.text.startsWith('NeoContainer') === true) {
      for (const member of node.members) {
        const name = member.name;
        if (name !== undefined && (ts.isIdentifier(name) || ts.isStringLiteral(name))) names.push(name.text);
      }
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return names;
}

function build0(cell: Cell): Built {
  return build(graphSource(cell), { emitter: 'optimized', testOverrides: cell.testOverrides, observation: cell.observation });
}

describe('T25 short member names', () => {
  it('flag off: every name kind short, unique, no fixed member hit', () => {
    for (const cell of CELLS) {
      const built = build0(cell);
      const off = memberNames(built.generated[0] ?? '');
      const on = memberNames(flagOn(built, cell));
      const readableOn = on.filter((name) => READABLE.test(name));
      const fixed = new Set([...on.filter((name) => !READABLE.test(name)), ...KNOWN_FIXED]);
      const perService = off.filter((name) => !fixed.has(name));
      // Short names exist: the flag-off build has as many per-service members as the flag-on build, none of them readable.
      expect(readableOn.length, `${cell.label}: the graph has per-service members`).toBeGreaterThan(8);
      expect(perService.length, `${cell.label}: one short member for each readable one`).toBe(readableOn.length);
      expect(off.filter((name) => READABLE.test(name)), `${cell.label}: no readable member left`).toEqual([]);
      expect(perService.every((name) => name.length <= 8), `${cell.label}: short ${perService.join(' ')}`).toBe(true);
      expect(perService.every((name) => IDENTIFIER.test(name)), `${cell.label}: identifiers`).toBe(true);
      expect(new Set(perService).size, `${cell.label}: unique`).toBe(perService.length);
      // A short name is none of the fixed members: every fixed member the flag-on build writes is still written, once.
      for (const name of on.filter((candidate) => !READABLE.test(candidate))) {
        expect(off.filter((candidate) => candidate === name).length, `${cell.label}: fixed ${name}`).toBe(on.filter((candidate) => candidate === name).length);
      }
      for (const name of perService) expect(KNOWN_FIXED as readonly string[], `${cell.label}: ${name}`).not.toContain(name);
      // The text holds no token name in a member.
      expect(perService.some((name) => /Svc|Dep|Made|plug|Closer|Waiter/.test(name)), `${cell.label}: no token name`).toBe(false);
    }

    // Past `_ic` (the 661st service of a `_<base36>` scheme): 700 services, none of them takes a fixed name.
    const classes = Array.from({ length: 700 }, (_, index) => `export class S${index} { readonly n = ${index}; }`).join('\n');
    const injections = Array.from({ length: 700 }, (_, index) => `{ token: S${index} }`).join(', ');
    const source = `${HEAD}\n${classes}\nexport const box = defineBuilderConfig({ name: 'Wide', injections: [${injections}] });\n`;
    const built = build(source, { emitter: 'optimized' });
    const graph = built.graphs[0];
    if (graph === undefined) throw new Error('no graph');
    const on = memberNames(new Generator(graph, {
      directSymbolNames: true,
      debugHelpers: true,
      testOverrides: false,
      emitter: 'optimized',
      provenance: { names: new NamePool([]) },
    }).generate());
    const off = memberNames(built.generated[0] ?? '');
    const perService = perServiceOf(off, on);
    expect(on.filter((name) => READABLE.test(name)).length, 'readable members').toBeGreaterThanOrEqual(700);
    expect(perService.length, 'short members').toBe(on.filter((name) => READABLE.test(name)).length);
    expect(new Set(perService).size, 'unique').toBe(perService.length);
    expect(perService.every((name) => name.length <= 8), 'short').toBe(true);
    for (const name of KNOWN_FIXED) expect(perService, name).not.toContain(name);
  }, 60000);

  it('name builders and _graph keep their result', () => {
    // The exported builders keep their signature and their readable result, whatever the flag.
    expect(getFactoryName('Svc_0bf2fbee')).toBe('create_Svc_0bf2fbee');
    expect(getFactoryName('a.b-c')).toBe('create_a_b_c');
    expect(getDirectName('Svc_0bf2fbee')).toBe('_direct_Svc_0bf2fbee');
    expect(getDirectName('Svc_0bf2fbee', 2)).toBe('_direct_Svc_0bf2fbee_2');
    expect(getReadName('Svc_0bf2fbee')).toBe('_get_Svc_0bf2fbee');
    // Short names exist where the flag is off, and `_graph` still answers its own data on each side of the flag.
    const cell = CELLS[0] as Cell;
    const built = build0(cell);
    const off = memberNames(built.generated[0] ?? '');
    expect(off.some((name) => READABLE.test(name)), 'flag off writes no readable member').toBe(false);
    const graph = built.graphs[0];
    if (graph === undefined) throw new Error('no graph');
    const debugOn = new Generator(graph, {
      directSymbolNames: true,
      debugHelpers: true,
      testOverrides: false,
      emitter: 'optimized',
      provenance: { names: new NamePool([]) },
    }).generate();
    expect(debugOn).toMatch(/\b_get_Svc_[0-9a-f]{8}\b/);
    expect(debugOn).toContain('public get _graph()');
    expect(debugOn).not.toContain('public get _graph() { return []; }');
    expect(built.generated[0]).toContain('public get _graph() { return []; }');
  });

  it('flag off: generating twice gives equal bytes', () => {
    const cell = CELLS[0] as Cell;
    const first = build0(cell);
    const names = memberNames(first.generated[0] ?? '');
    expect(names.some((name) => READABLE.test(name)), 'short names exist').toBe(false);
    expect(first.generated[0]?.length, 'a text was generated').toBeGreaterThan(500);
    const graph = first.graphs[0];
    if (graph === undefined) throw new Error('no graph');
    const render = (): string => new Generator(graph, {
      directSymbolNames: true,
      debugHelpers: false,
      testOverrides: false,
      emitter: 'optimized',
      provenance: { names: new NamePool([]) },
    }).generate();
    expect(render()).toBe(render());
  });

  it('local and class member named like a short member resolve', async () => {
    // The names come from the flag-off build of the same graph. A factory local and a user class member then take exactly those
    // names, and three of them clash inside one class: the container must build and resolve its own services.
    const container = (made: string, factory: string): string => `${HEAD}
export class Dep { readonly tag = 'dep'; }
${made}
export const box = defineBuilderConfig({ name: 'Clash', injections: [{ token: Dep }, { token: Made, useFactory: true, dependencies: [Dep], provider: ${factory} }] });
`;
    const plain = build(container('export class Made { constructor(readonly tag: string) {} }', '(ctx) => new Made(ctx.resolve(Dep).tag)'), { emitter: 'optimized' });
    const shorts = perServiceOf(memberNames(plain.generated[0] ?? ''), memberNames(flagOn(plain, { testOverrides: false, observation: false })));
    expect(shorts.length, 'the flag-off build writes per-service members').toBeGreaterThanOrEqual(3);
    expect(shorts.every((name) => name.length <= 8), `short: ${shorts.join(' ')}`).toBe(true);
    const [first, second, third] = shorts as [string, string, string];
    // `Made` is a user class whose members carry three of the emitted names. The factory has locals of those names too.
    const made = `export class Made { ${first} = 'user-field'; static ${third} = 'user-static'; constructor(readonly tag: string) {} ${second}(): string { return 'user-method'; } }`;
    const factory = `(ctx) => { const ${first} = ctx.resolve(Dep); const ${second} = new Made(${first}.tag); const ${third} = ${second}; return ${third}; }`;
    await withBuilt(container(made, factory), { emitter: 'optimized' }, (built) => {
      const box = built.box();
      const instance = one(box, built.exports.Made) as object;
      expect(Reflect.get(instance, 'tag')).toBe('dep');
      expect(Reflect.get(instance, first)).toBe('user-field');
      expect(Reflect.apply(Reflect.get(instance, second) as () => string, instance, [])).toBe('user-method');
      expect(Reflect.get(built.exports.Made as object, third)).toBe('user-static');
      expect(Reflect.get(one(box, built.exports.Dep) as object, 'tag')).toBe('dep');
    });
  });

  it('700 async services each resolve their own instance', async () => {
    const classes = Array.from({ length: 700 }, (_, index) => `export class A${index} { readonly n = ${index}; }`).join('\n');
    const injections = Array.from({ length: 700 }, (_, index) => `{ token: A${index}, useFactory: true, dependencies: [], provider: async () => new A${index}() }`).join(', ');
    const source = `${HEAD}\n${classes}\nexport const box = defineBuilderConfig({ name: 'Wide', injections: [${injections}] });\n`;
    const built = build(source, { emitter: 'optimized' });
    try {
      const generated = built.generated[0] ?? '';
      expect(memberNames(generated).some((name) => READABLE.test(name)), 'short names exist').toBe(false);
      const box = built.box();
      await method(box, 'initialize');
      const seen = new Set<unknown>();
      for (let index = 0; index < 700; index += 1) {
        const instance = one(box, built.exports[`A${index}`]);
        expect(instance, `A${index}`).toBeInstanceOf(built.exports[`A${index}`] as new () => object);
        expect(Reflect.get(instance as object, 'n')).toBe(index);
        seen.add(instance);
      }
      expect(seen.size).toBe(700);
    } finally {
      await built.close();
    }
  }, 60000);

  it('not-found message is exact with the flag off', () => {
    const built = build(`${HEAD}
export class Known {}
export class Unknown_Token_X {}
export const box = defineBuilderConfig({ name: 'Lookup', injections: [{ token: Known }] });
`, { emitter: 'optimized' });
    expect(memberNames(built.generated[0] ?? '').some((name) => READABLE.test(name)), 'short names exist').toBe(false);
    let message = '';
    try {
      one(built.box(), built.exports.Unknown_Token_X);
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toBe('[Lookup] Service not found or token not registered: Unknown_Token_X');
  });
});
