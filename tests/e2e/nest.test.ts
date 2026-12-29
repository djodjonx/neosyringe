/**
 * #629, #628: the check reads the partials of a container at every depth, as the build does. Each refused program is
 * checked and built; each accepted one is built and run, and reads a nested token of its own. Needs `pnpm build`.
 */
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { executeFixture } from './helpers/execute-fixture';
import { closeView, openProgramView, projectOf } from './helpers/program-view';

// The built analyzer, as the built plugin reads it.
const { Analyzer } = await import('../../packages/core/dist/analyzer/index.mjs' as string) as typeof import('@djodjonx/neosyringe-core/analyzer');

const FILE = path.join(process.cwd(), 'tests/e2e/fixtures/t00-program.ts');
const TSCONFIG = path.join(process.cwd(), 'tests/e2e/fixtures/tsconfig.harness.json');

/** Marks where an error must sit: it is written right before it. */
const AT = '/*!*/';

const HEAD = `import { defineBuilderConfig, definePartialConfig, useInterface } from '@djodjonx/neosyringe';
class A { tag = 'a'; }
class B { tag = 'b'; }
class Z { tag = 'z'; }
`;

const lines = (...written: string[]): string => `${HEAD}${written.join('\n')}\n`;
const partial = (name: string, registrations: string, more = ''): string =>
  `const ${name} = definePartialConfig({ ${more}injections: [${registrations}] });`;
const builder = (name: string, registrations: string, more = ''): string =>
  `const ${name} = defineBuilderConfig({ name: '${name}', ${more}injections: [${registrations}] });`;
/** The builder `c`, its error marked. */
const markedC = (registrations: string, more: string): string => builder('c', registrations, more).replace('= ', `= ${AT}`);
const run = (expression: string): string => `export function run() { return ${expression}; }`;

/** `p0`, then `p` that extends it: the registrations of `p0` are nested for a builder that extends `p`. */
const nested = (registrations: string, more = ''): string[] => [partial('p0', registrations, more), partial('p', '', 'extends: [p0], ')];
const ONE = '{ token: A }';
const EXTENDS_P = 'extends: [p], ';

interface Refusal {
  line: number;
  column: number;
  code: string | undefined;
  message: string;
}

function check(source: string): Refusal[] {
  const view = openProgramView({ files: { [FILE]: source }, options: projectOf(TSCONFIG).options });
  try {
    return new Analyzer(view, { root: process.cwd(), validation: 'strict' }).extractAllErrors().map((error) => ({
      line: error.line + 1,
      column: error.character + 1,
      code: error.code,
      message: error.message,
    }));
  } finally {
    closeView(view);
  }
}

/** The places of the marks of a source, in order. */
function marks(source: string): Array<{ line: number; column: number }> {
  return source.split('\n').flatMap((text, index) => {
    const found: Array<{ line: number; column: number }> = [];
    for (let at = text.indexOf(AT); at !== -1; at = text.indexOf(AT, at + 1)) found.push({ line: index + 1, column: at + AT.length + 1 });
    return found;
  });
}

/** The check gives one error per mark, and the build stops on the first one, at the same place with the same text. */
async function refused(source: string, ...errors: Array<[code: string | undefined, message: string]>): Promise<void> {
  const expected = marks(source).map((place, index) => ({ ...place, code: errors[index]?.[0], message: errors[index]![1] }));
  expect(check(source)).toEqual(expected);
  const built = await executeFixture(source);
  const diagnostic = built.phase === 'build' ? built.diagnostic : JSON.stringify(built);
  // The build prints the type of an error that has no code.
  expect(diagnostic).toContain(`t00-program.ts:${expected[0]!.line}:${expected[0]!.column} error ${expected[0]!.code ?? 'missing'}`);
  expect(diagnostic).toContain(expected[0]!.message);
}

/** The check gives nothing, and the built program runs and answers `value`. */
async function accepted(source: string, value: unknown): Promise<void> {
  expect(check(source)).toEqual([]);
  expect(await executeFixture(source)).toEqual({ phase: 'ok', value, transformed: true });
}

const notRegistered = (dependency: string, by: string): [string, string] => [
  'NEO_MISSING_PROVIDER',
  `Missing injection: '${dependency}' required by '${by}' is not registered in this builder nor its parents/extends`,
];
/** The error a direct partial gives. */
const unmet = (token: string, label: string): [undefined, string] => [
  undefined,
  `Missing token: '${token}' is declared in '${label}.expects' but is not provided by this builder or its parent container.`,
];
const captured = (container: string): [string, string] => [
  'NEO_DISPOSABLE_TRANSIENT_CAPTURED',
  `NEO_DISPOSABLE_TRANSIENT_CAPTURED: container '${container}' singleton 'S' captures disposable transient 'D'. A transient is `
  + "owned by the caller and is never closed by the container. Register it as a singleton, or construct it inside the singleton and close it from that service's own dispose.",
];
const cycle = (chain: string): [string, string] => ['NEO_CYCLE', `Circular dependency detected: ${chain}`];

const SERVICE = 'class S { constructor(readonly a: A) {} }';
const CLOSED_K = (more: string): string => builder('k', '', `${more}optimization: { mode: 'closed', roots: [A] }, `);

describe('a token of a nested partial', () => {
  it('resolve', async () => {
    await accepted(lines(
      ...nested(ONE),
      partial('q', '', 'extends: [p], '),
      builder('c', '', 'extends: [q], '),
      builder('d', '', 'useContainer: c, '),
      run('[c.resolve(A).tag, d.resolve(A).tag].join()'),
    ), 'a,a');
  });

  it('service', async () => {
    await accepted(lines(SERVICE, ...nested(ONE), builder('c', '{ token: S }', EXTENDS_P), run('c.resolve(S).a.tag')), 'a');
  });

  it('child service', async () => {
    await accepted(lines(
      SERVICE,
      ...nested(ONE),
      builder('c', '', EXTENDS_P),
      builder('d', '{ token: S }', 'useContainer: c, '),
      run('d.resolve(S).a.tag'),
    ), 'a');
  });

  it('closed root', async () => {
    await accepted(lines(
      SERVICE,
      ...nested(ONE),
      CLOSED_K(EXTENDS_P),
      builder('c', '{ token: S }', 'useContainer: k, '),
      run('c.resolve(S).a.tag'),
    ), 'a');
  });

  it('unregistered', async () => {
    const source = lines(...nested(ONE), builder('c', '', EXTENDS_P), run(`[c.resolve(A).tag, ${AT}c.resolve(Z).tag].join()`));
    expect(check(source)).toEqual([expect.objectContaining({ ...marks(source)[0], code: 'NEO_MISSING_PROVIDER' })]);
    expect(await executeFixture(source)).toMatchObject({ phase: 'build' });
  });

  it('private', async () => {
    const source = lines(
      'class S { constructor(readonly b: B) {} }',
      ...nested(`${ONE}, { token: B }`),
      CLOSED_K(EXTENDS_P),
      builder('c', `{ ${AT}token: S }`, 'useContainer: k, '),
      run('k.resolve(A).tag'),
    );
    await refused(source, notRegistered('B', 'S'));
  });

  // A closed parent gives a nested root to the services of a child, and to no `resolve` of the child, as before.
  it('closed parent resolve', async () => {
    const source = lines(...nested(ONE), CLOSED_K(EXTENDS_P), builder('c', '', 'useContainer: k, '), `${AT}c.resolve(A);`);
    expect(check(source)).toEqual([expect.objectContaining({ ...marks(source)[0], code: 'NEO_MISSING_PROVIDER' })]);
    expect(await executeFixture(source)).toMatchObject({ phase: 'build' });
  });
});

describe('expects of a nested partial', () => {
  const NEEDS_B = 'class S { constructor(readonly b: B) {} }';
  const EXPECTING = partial('p0', '{ token: S }', 'expects: [B], ');
  const RUN = run('c.resolve(S).b.tag');

  it('by nested', async () => {
    await accepted(lines(NEEDS_B, EXPECTING, partial('p1', '{ token: B }'), partial('p', '', 'extends: [p0, p1], '), builder('c', '', EXTENDS_P), RUN), 'b');
  });

  it('by middle', async () => {
    await accepted(lines(NEEDS_B, EXPECTING, partial('p', '{ token: B }', 'extends: [p0], '), builder('c', '', EXTENDS_P), RUN), 'b');
  });

  it('by container', async () => {
    await accepted(lines(NEEDS_B, EXPECTING, partial('p', '', 'extends: [p0], '), builder('c', '{ token: B }', EXTENDS_P), RUN), 'b');
  });

  it('by parent', async () => {
    await accepted(lines(
      NEEDS_B,
      EXPECTING,
      partial('p', '', 'extends: [p0], '),
      builder('k', '{ token: B }'),
      builder('c', '', 'useContainer: k, extends: [p], '),
      RUN,
    ), 'b');
  });

  it('unmet used', async () => {
    const source = lines(NEEDS_B, EXPECTING, partial('p', '', 'extends: [p0], '), markedC('', EXTENDS_P), run('1'));
    await refused(source, unmet('B', 'p0'));
  });

  it('unmet unused', async () => {
    const source = lines(...nested(ONE, 'expects: [B], '), markedC('', EXTENDS_P), run('1'));
    await refused(source, unmet('B', 'p0'));
  });
});

describe('registrations over a nested partial', () => {
  const I = "interface I { tag: string }\nclass X implements I { tag = 'x'; }\nclass Y implements I { tag = 'y'; }";
  const iface = (provider: string, more = ''): string => `{ token: useInterface<I>(), provider: ${provider}${more} }`;

  it('override', async () => {
    await accepted(lines(
      I,
      ...nested(`${iface('X')}, ${ONE}`),
      builder('c', iface('Y', ', scoped: true'), EXTENDS_P),
      run('[c.resolve(useInterface<I>()).tag, c.resolve(A).tag].join()'),
    ), 'y,a');
  });

  it('resolveAll', async () => {
    await accepted(lines(
      I,
      ...nested(`${iface('X', ', multi: true')}, ${iface('Y', ', multi: true')}, ${ONE}`),
      builder('c', '', EXTENDS_P),
      run('[...c.resolveAll(useInterface<I>()).map((item) => item.tag), c.resolve(A).tag].join()'),
    ), 'x,y,a');
  });

  it('needs resolveAll', async () => {
    const source = lines(
      'class K { constructor(readonly a: A) {} }',
      partial('p0', `{ ${AT}token: K }`, 'expects: [A], '),
      partial('p1', '{ token: A, multi: true }'),
      partial('p', '', 'extends: [p0, p1], '),
      builder('c', '', EXTENDS_P),
      run('1'),
    );
    await refused(source, [
      'NEO_MULTI_REQUIRES_RESOLVE_ALL',
      "Constructor parameter 'a' of 'K' takes 'A', which only has multi: true registrations, so it would receive undefined. "
      + "Register 'A' once without multi: true (a single provider), or read every contribution with resolveAll('A').",
    ]);
  });
});

describe('a cycle across partials', () => {
  const PAIR = 'class CA { ta = 1; constructor(b: CB) {} }\nclass CB { tb = 1; constructor(a: CA) {} }';
  const first = partial('p1', '{ token: CA }', 'expects: [CB], ');
  const second = partial('p2', `${AT}{ token: CB }`, 'expects: [CA], ');
  const CHAIN = cycle('CA -> CB -> CA');

  it('cycle pair', async () => {
    await refused(lines(PAIR, first, second, builder('c', '', 'extends: [p1, p2], '), run('1')), CHAIN);
  });

  it('cycle container', async () => {
    await refused(lines(PAIR, first, builder('c', `${AT}{ token: CB }`, 'extends: [p1], '), run('1')), CHAIN);
  });

  it('cycle nested', async () => {
    await refused(lines(PAIR, first, second, partial('p', '', 'extends: [p1, p2], '), builder('c', '', EXTENDS_P), run('1')), CHAIN);
  });

  it('cycle multi', async () => {
    const source = lines(
      PAIR,
      partial('p1', '{ token: CA, useFactory: true, provider: (r) => new CA(r.resolveAll(CB)[0]!), dependencies: [{ all: CB }] }', 'expects: [CB], '),
      partial('p2', `${AT}{ token: CB, multi: true }`, 'expects: [CA], '),
      partial('p', '', 'extends: [p1, p2], '),
      builder('c', '', EXTENDS_P),
      run('1'),
    );
    await refused(source, CHAIN);
  });

  it('scoped cycle', async () => {
    await accepted(lines(
      PAIR,
      'class CB2 { tb = 2; }',
      first,
      partial('p2', '{ token: CB }', 'expects: [CA], '),
      partial('p', '', 'extends: [p1, p2], '),
      builder('c', '{ token: CB, provider: CB2, scoped: true }', EXTENDS_P),
      run('c.resolve(CA).ta'),
    ), 1);
  });

  it('inner and cross', async () => {
    const source = lines(
      PAIR,
      'class X { tx = 1; constructor(y: Y) {} }\nclass Y { ty = 1; constructor(x: X) {} }',
      partial('p1', `{ token: X }, ${AT}{ token: Y }, { token: CA }`, 'expects: [CB], '),
      second,
      partial('p', '', 'extends: [p1, p2], '),
      builder('c', '', EXTENDS_P),
      run('1'),
    );
    await refused(source, cycle('X -> Y -> X'), CHAIN);
  });
});

describe('a disposable transient of a nested partial', () => {
  const D = "class D { d = 'd'; dispose() {} }";
  const S = 'class S { constructor(readonly d: D) {} }';
  const TRANSIENT = "{ token: D, lifecycle: 'transient' }";

  it('container captor', async () => {
    await refused(lines(D, S, ...nested(TRANSIENT), builder('c', `${AT}{ token: S }`, EXTENDS_P), run('1')), captured('c'));
  });

  it('direct captor', async () => {
    const source = lines(
      D,
      S,
      partial('p0', TRANSIENT),
      partial('p', `${AT}{ token: S }`, 'extends: [p0], expects: [D], '),
      builder('c', '', EXTENDS_P),
      run('1'),
    );
    await refused(source, captured('c'));
  });

  it('child captor', async () => {
    const source = lines(D, S, ...nested(TRANSIENT), builder('k', '', EXTENDS_P), builder('c', `${AT}{ token: S }`, 'useContainer: k, '), run('1'));
    await refused(source, captured('c'));
  });

  it('nested captor', async () => {
    await accepted(lines(
      D,
      S,
      partial('p00', TRANSIENT),
      partial('p0', '{ token: S }', 'extends: [p00], expects: [D], '),
      partial('p', '', 'extends: [p0], '),
      builder('c', '', EXTENDS_P),
      run('c.resolve(S).d.d'),
    ), 'd');
  });

  it('replaced transient', async () => {
    await accepted(lines(
      D,
      S,
      "class D2 { d = 'd2'; dispose() {} }",
      ...nested(`${TRANSIENT}, ${ONE}`),
      builder('c', '{ token: D, provider: D2, scoped: true }, { token: S }', EXTENDS_P),
      run('[c.resolve(S).d.d, c.resolve(A).tag].join()'),
    ), 'd2,a');
  });

  it('captures as today', async () => {
    await accepted(lines(
      D,
      "class E { e = 'e'; dispose() {} }",
      "class D3 { d = 'd3'; dispose() {} }",
      'class Optional { constructor(readonly e?: E) {} }',
      'class Many { constructor(readonly n: number) {} }',
      ...nested(`{ token: E, lifecycle: 'transient' }, { token: D, lifecycle: 'transient', multi: true }, ${ONE}`),
      builder(
        'c',
        '{ token: Optional }, { token: D, provider: D3, multi: true }, '
        + '{ token: Many, useFactory: true, provider: (r) => new Many(r.resolveAll(D).length), dependencies: [{ all: D }] }',
        EXTENDS_P,
      ),
      run('[c.resolve(Optional).e?.e, c.resolve(Many).n, c.resolve(A).tag].join()'),
    ), 'e,2,a');
  });
});

// The build reads one key for both spellings. The rule that asks for one way reads the listed partials only, as before.
describe('two spellings, one of them in a nested partial', () => {
  const BOX = "class Box<T = string> { tag = 'box'; }\nclass Box2 { tag = 'box2'; }";

  it('scoped override', async () => {
    await accepted(lines(
      BOX,
      ...nested('{ token: Box }'),
      builder('c', '{ token: useInterface<Box>(), provider: Box2, scoped: true }', EXTENDS_P),
      run('c.resolve(useInterface<Box>()).tag'),
    ), 'box2');
  });

  it('multi', async () => {
    await accepted(lines(
      BOX,
      ...nested('{ token: Box, multi: true }'),
      builder('c', '{ token: useInterface<Box>(), provider: Box2, multi: true }', EXTENDS_P),
      run('c.resolveAll(useInterface<Box>()).length'),
    ), 2);
  });
});
