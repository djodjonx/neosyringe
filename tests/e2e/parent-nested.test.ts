/**
 * #660 (MG-72): for a token the container does not register, the nearest level that ends up with it answers, whatever the
 * depth of its partials. Each refused program is checked and built; each accepted one is built and run. Needs `pnpm build`.
 *
 * `c` uses `k`, `k` uses `g`. `k` lists `outer`, which extends `inner`. `g` lists `gp`.
 */
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { executeFixture } from './helpers/execute-fixture';
import { closeView, openProgramView, projectOf } from './helpers/program-view';

// The built analyzer, as the built plugin reads it.
const { Analyzer } = await import('../../packages/core/dist/analyzer/index.mjs' as string) as typeof import('@djodjonx/neosyringe-core/analyzer');

const FILE = path.join(process.cwd(), 'tests/e2e/fixtures/t00-program.ts');
const TSCONFIG = path.join(process.cwd(), 'tests/e2e/fixtures/tsconfig.harness.json');

/** Marks where the error must sit: it is written right before it. */
const AT = '/*!*/';

const CAPTOR = `${AT}{ token: S }`;
const TRANSIENT_D = "{ token: D, lifecycle: 'transient' }";
const SCOPED_TRANSIENT_D = "{ token: D, lifecycle: 'transient', scoped: true }";
const SINGLE_D = '{ token: D }';
const SCOPED_D = '{ token: D, scoped: true }';
/** `Mine` takes a transient `D`; `Plain` builds nothing. */
const MINE = "{ token: T, provider: Mine, lifecycle: 'transient' }";
const PLAIN = "{ token: T, provider: Plain, lifecycle: 'transient' }";
const SCOPED_MINE = "{ token: T, provider: Mine, lifecycle: 'transient', scoped: true }";
const SCOPED_PLAIN = "{ token: T, provider: Plain, lifecycle: 'transient', scoped: true }";

const partial = (name: string, registrations: string, more = ''): string =>
  `const ${name} = definePartialConfig({ ${more}injections: [${registrations}] });`;
const builder = (name: string, registrations: string, more = ''): string =>
  `const ${name} = defineBuilderConfig({ name: '${name}', ${more}injections: [${registrations}] });`;
const closedOn = (root: string): string => `optimization: { mode: 'closed', roots: [${root}] }, `;
const run = 'export function run() { return 1; }';

/** `S` takes `T`; with `direct`, it takes `D` itself. */
const lines = (written: readonly string[], direct = false): string => [
  "import { defineBuilderConfig, definePartialConfig } from '@djodjonx/neosyringe';",
  "class D { static open = 0; d = 'd'; constructor() { D.open += 1; } dispose() { D.open -= 1; } }",
  'class T { constructor(readonly d: D) {} }',
  `class S { constructor(readonly t: ${direct ? 'D' : 'T'}) {} }`,
  'class Mine { constructor(readonly d: D) {} }',
  'class Plain { readonly d = undefined as unknown as D; }',
  ...written,
  '',
].join('\n');

/** What a program changes from the issue's. */
interface Shape {
  gp?: string;
  inner?: string;
  innerMore?: string;
  g?: string;
  c?: string;
  /** What `c` lists besides `S`, written before the builders. */
  cPartials?: readonly string[];
  cMore?: string;
  kMore?: string;
  /** A container `m` between `c` and `k`. */
  between?: boolean;
  direct?: boolean;
  run?: string;
}

function program(shape: Shape): string {
  const { gp, inner = '', innerMore = '', g = '', c = CAPTOR, cPartials = [], cMore = '', kMore = '', between = false } = shape;
  return lines([
    ...(gp === undefined ? [] : [partial('gp', gp)]),
    builder('g', g, gp === undefined ? '' : 'extends: [gp], '),
    partial('inner', inner, innerMore),
    partial('outer', '', 'extends: [inner], '),
    builder('k', '', `useContainer: g, extends: [outer], ${kMore}`),
    ...(between ? [builder('m', '', 'useContainer: k, ')] : []),
    ...cPartials,
    builder('c', c, `useContainer: ${between ? 'm' : 'k'}, ${cMore}`),
    shape.run ?? run,
  ], shape.direct);
}

/** `S` in a partial `c` lists. */
const LISTED_S: Partial<Shape> = { c: '', cPartials: [partial('p', CAPTOR, 'expects: [T], ')], cMore: 'extends: [p], ' };

/** The leaking program of the issue: `gp` has a `Plain` `T`, `inner` a transient `D` and a `Mine` `T`. */
const LEAK: Shape = { gp: PLAIN, inner: `${TRANSIENT_D}, ${SCOPED_MINE}` };
/** The other way round: `gp` has the transient `D` and the `Mine` `T`, `inner` a `Plain` one. */
const SAFE: Shape = { gp: `${TRANSIENT_D}, ${MINE}`, inner: SCOPED_PLAIN };

const message = (dependency = 'D'): string =>
  `NEO_DISPOSABLE_TRANSIENT_CAPTURED: container 'c' singleton 'S' captures disposable transient '${dependency}'. A transient is `
  + 'owned by the caller and is never closed by the container. Register it as a singleton, or construct it inside the singleton '
  + "and close it from that service's own dispose.";

function check(source: string) {
  const view = openProgramView({ files: { [FILE]: source }, options: projectOf(TSCONFIG).options });
  try {
    return new Analyzer(view, { root: process.cwd(), validation: 'strict' }).extractAllErrors().map((error) => ({
      line: error.line + 1,
      column: error.character + 1,
      code: error.code,
      message: error.message,
      chain: error.context?.chain,
    }));
  } finally {
    closeView(view);
  }
}

/** The place of the mark of a source. */
function mark(source: string): { line: number; column: number } {
  const written = source.split('\n');
  const line = written.findIndex((text) => text.includes(AT));
  return { line: line + 1, column: written[line]!.indexOf(AT) + AT.length + 1 };
}

/** The check gives one capture of `D` at the mark, through `chain`, and the build stops on it, at the same place with the same text. */
async function refused(source: string, chain = ['S', 'T', 'D']): Promise<void> {
  const place = mark(source);
  expect(check(source)).toEqual([{ ...place, code: 'NEO_DISPOSABLE_TRANSIENT_CAPTURED', message: message(), chain }]);
  const built = await executeFixture(source);
  const diagnostic = built.phase === 'build' ? built.diagnostic : JSON.stringify(built);
  expect(diagnostic).toContain(`t00-program.ts:${place.line}:${place.column} error NEO_DISPOSABLE_TRANSIENT_CAPTURED`);
  expect(diagnostic).toContain(message());
}

/** The check gives nothing, and the built program runs, answers `value` and closes every `D` it built. */
async function accepted(source: string, value: unknown): Promise<void> {
  expect(check(source)).toEqual([]);
  expect(await executeFixture(source)).toEqual({ phase: 'ok', value: [value, 0], transformed: true });
}

/** Reads `expression`, destroys the containers in order, and answers what was read with the number of `D` left open. */
const runClosed = (expression: string, ...containers: string[]): string =>
  `export async function run() { const read = ${expression}; ${containers.map((name) => `await ${name}.destroy(); `).join('')}`
  + 'return [read, D.open]; }';

/** What `S` of an accepted program holds: a `Plain` `T` has no `D`. */
const NO_D = runClosed('c.resolve(S).t.d ?? null', 'c', 'k', 'g');

describe('a disposable transient a nested partial of a parent gives', () => {
  it('issue program', async () => {
    await refused(program(LEAK));
  });

  it('refused, T direct in g', async () => {
    await refused(program({ g: PLAIN, inner: `${TRANSIENT_D}, ${SCOPED_MINE}` }));
  });

  it('refused, S in a listed partial', async () => {
    await refused(program({ ...LEAK, ...LISTED_S }));
  });

  it('refused, m between c and k', async () => {
    await refused(program({ ...LEAK, between: true }));
  });

  it('refused, k closed on T', async () => {
    await refused(program({ ...LEAK, kMore: closedOn('T') }));
  });

  it('refused, T singleton in gp', async () => {
    await refused(program({ ...LEAK, gp: '{ token: T, provider: Plain }' }));
  });

  it('refused, D singleton in gp', async () => {
    await refused(program({ gp: `${SINGLE_D}, ${PLAIN}`, inner: `${SCOPED_TRANSIENT_D}, ${SCOPED_MINE}` }));
  });

  // `inner` is nested in `g`, the `Plain` `T` is listed by `h`, the parent of `g`, and `k` is empty.
  it('refused, one level up', async () => {
    await refused(lines([
      partial('hp', PLAIN),
      builder('h', '', 'extends: [hp], '),
      partial('inner', `${TRANSIENT_D}, ${SCOPED_MINE}`),
      partial('outer', '', 'extends: [inner], '),
      builder('g', '', 'useContainer: h, extends: [outer], '),
      builder('k', '', 'useContainer: g, '),
      builder('c', CAPTOR, 'useContainer: k, '),
      run,
    ]));
  });

  it('refused, S takes D', async () => {
    await refused(program({ gp: SINGLE_D, inner: SCOPED_TRANSIENT_D, direct: true }), ['S', 'D']);
  });

  it('refused, S in a nested partial', async () => {
    await refused(program({
      ...LEAK,
      c: '',
      cPartials: [partial('pin', CAPTOR, 'expects: [T], '), partial('pout', '', 'extends: [pin], ')],
      cMore: 'extends: [pout], ',
    }));
  });

  it('refused, gp nested in g', async () => {
    await refused(lines([
      partial('gp', PLAIN),
      partial('gouter', '', 'extends: [gp], '),
      builder('g', '', 'extends: [gouter], '),
      partial('inner', `${TRANSIENT_D}, ${SCOPED_MINE}`),
      partial('outer', '', 'extends: [inner], '),
      builder('k', '', 'useContainer: g, extends: [outer], '),
      builder('c', CAPTOR, 'useContainer: k, '),
      run,
    ]));
  });

  it('refused, inner listed by k', async () => {
    await refused(lines([
      partial('gp', PLAIN),
      builder('g', '', 'extends: [gp], '),
      partial('inner', `${TRANSIENT_D}, ${SCOPED_MINE}`),
      builder('k', '', 'useContainer: g, extends: [inner], '),
      builder('c', CAPTOR, 'useContainer: k, '),
      run,
    ]));
  });

  it('refused, c replaces T', async () => {
    await refused(program({ gp: `${TRANSIENT_D}, ${PLAIN}`, inner: SCOPED_PLAIN, c: `${SCOPED_MINE}, ${CAPTOR}` }));
  });

  // `U` of `g` is built on the `T` of `g`: the `Plain` one of `k` is not given to it.
  it('refused, a transient of g takes the T of g', async () => {
    const source = program({
      gp: `${TRANSIENT_D}, ${MINE}, { token: U, lifecycle: 'transient' }`,
      inner: SCOPED_PLAIN,
    }).replace('class S { constructor(readonly t: T) {} }', 'class U { constructor(readonly t: T) {} }\nclass S { constructor(readonly u: U) {} }');
    await refused(source, ['S', 'U', 'T', 'D']);
  });
});

describe('a nested partial of a parent that gives no disposable transient', () => {
  it('accepted, inner T Plain', async () => {
    await accepted(program({ ...SAFE, c: '{ token: S }', run: NO_D }), null);
  });

  it('accepted, T direct in g', async () => {
    await accepted(program({ g: `${TRANSIENT_D}, ${MINE}`, inner: SCOPED_PLAIN, c: '{ token: S }', run: NO_D }), null);
  });

  it('accepted, S in a listed partial', async () => {
    await accepted(program({ ...SAFE, c: '', cPartials: [partial('p', '{ token: S }', 'expects: [T], ')], cMore: 'extends: [p], ', run: NO_D }), null);
  });

  it('accepted, m between c and k', async () => {
    await accepted(program({ ...SAFE, c: '{ token: S }', between: true, run: runClosed('c.resolve(S).t.d ?? null', 'c', 'm', 'k', 'g') }), null);
  });

  it('accepted, k closed on T', async () => {
    await accepted(program({ ...SAFE, c: '{ token: S }', kMore: closedOn('T'), run: NO_D }), null);
  });

  it('accepted, inner T singleton', async () => {
    await accepted(program({ ...SAFE, inner: '{ token: T, provider: Plain, scoped: true }', c: '{ token: S }', run: NO_D }), null);
  });

  it('accepted, S takes D', async () => {
    await accepted(program({
      gp: TRANSIENT_D,
      inner: SCOPED_D,
      direct: true,
      c: '{ token: S }',
      run: runClosed('c.resolve(S).t.d', 'c', 'k', 'g'),
    }), 'd');
  });

  it('accepted, c replaces T', async () => {
    await accepted(program({ ...LEAK, c: `${SCOPED_PLAIN}, { token: S }`, run: NO_D }), null);
  });

  it('accepted, a transient of g takes the T of g', async () => {
    const source = program({
      gp: `${TRANSIENT_D}, ${PLAIN}, { token: U, lifecycle: 'transient' }`,
      inner: SCOPED_MINE,
      innerMore: 'expects: [D], ',
      c: '{ token: S }',
      run: runClosed('c.resolve(S).u.t.d ?? null', 'c', 'k', 'g'),
    }).replace('class S { constructor(readonly t: T) {} }', 'class U { constructor(readonly t: T) {} }\nclass S { constructor(readonly u: U) {} }');
    await accepted(source, null);
  });
});
