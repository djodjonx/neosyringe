/**
 * #654 (MG-70): a registration that the container, or a parent, replaces is neither a captor nor a target. Each refused
 * program is checked and built; each accepted one is built and run. Needs `pnpm build`.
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

const HEAD = `import { defineBuilderConfig, definePartialConfig } from '@djodjonx/neosyringe';
class D { static open = 0; d = 'd'; constructor() { D.open += 1; } dispose() { D.open -= 1; } }
`;

const lines = (...written: string[]): string => `${HEAD}${written.join('\n')}\n`;
const partial = (name: string, registrations: string, more = ''): string =>
  `const ${name} = definePartialConfig({ ${more}injections: [${registrations}] });`;
const builder = (name: string, registrations: string, more = ''): string =>
  `const ${name} = defineBuilderConfig({ name: '${name}', ${more}injections: [${registrations}] });`;
const run = (expression: string): string => `export function run() { return ${expression}; }`;

const TRANSIENT = "{ token: D, lifecycle: 'transient' }";
const SINGLETON = '{ token: D }';
const SCOPED_TRANSIENT = "{ token: D, lifecycle: 'transient', scoped: true }";
const SCOPED_SINGLETON = '{ token: D, scoped: true }';
const NEEDS_D = 'class S { constructor(readonly d: D) {} }';
const CAPTOR = `${AT}{ token: S }`;

/** `a` lists a transient `D`, `b` lists the singleton that keeps it. */
const A = partial('a', TRANSIENT);
const B = partial('b', CAPTOR, 'expects: [D], ');

const MESSAGE = "A transient is owned by the caller and is never closed by the container. Register it as a singleton, or construct "
  + "it inside the singleton and close it from that service's own dispose.";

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

/** The place of the one mark of a source. */
function mark(source: string): { line: number; column: number } {
  const found = source.split('\n').flatMap((text, index) => {
    const at = text.indexOf(AT);
    return at === -1 ? [] : [{ line: index + 1, column: at + AT.length + 1 }];
  });
  expect(found).toHaveLength(1);
  return found[0]!;
}

/** The check gives one capture of `D` by `S`, at the mark, and the build stops on it, at the same place with the same text. */
async function refused(source: string, container = 'c'): Promise<void> {
  const expected = {
    ...mark(source),
    code: 'NEO_DISPOSABLE_TRANSIENT_CAPTURED',
    message: `NEO_DISPOSABLE_TRANSIENT_CAPTURED: container '${container}' singleton 'S' captures disposable transient 'D'. ${MESSAGE}`,
  };
  expect(check(source)).toEqual([expected]);
  const built = await executeFixture(source);
  const diagnostic = built.phase === 'build' ? built.diagnostic : JSON.stringify(built);
  expect(diagnostic).toContain(`t00-program.ts:${expected.line}:${expected.column} error NEO_DISPOSABLE_TRANSIENT_CAPTURED`);
  expect(diagnostic).toContain(expected.message);
}

/** The check gives nothing, and the built program runs, answers `value` and leaves `open` of the `D` it built open. */
async function accepted(source: string, value: unknown, open = 0): Promise<void> {
  expect(check(source)).toEqual([]);
  expect(await executeFixture(source)).toEqual({ phase: 'ok', value: [value, open], transformed: true });
}

/** Reads `expression`, destroys the containers, and answers what was read with the number of `D` left open. */
const runClosed = (expression: string, ...containers: string[]): string => {
  const destroyed = (containers.length > 0 ? containers : ['c']).map((name) => `await ${name}.destroy();`).join(' ');
  return `export async function run() { const read = ${expression}; ${destroyed} return [read, D.open]; }`;
};
const READ = 'c.resolve(S).d.d';

/** A container over `a` and `b` that registers `registrations` itself. */
const child = (registrations: string, partials = 'a, b'): string => builder('c', registrations, `extends: [${partials}], `);

/** `k` has `registrations` through its partials, and `c`, its child, has the singleton. */
const underParent = (parent: string[], tail: string): string => lines(
  NEEDS_D,
  ...parent,
  builder('c', CAPTOR, 'useContainer: k, '),
  tail,
);

/** `g`, then `k` over `a` and `o`, which extends `e`: each of `g`, `a` and `e` registers a `D`. */
const underGrandparent = (g: string, a: string, e: string): string[] => [
  builder('g', g),
  partial('a', a),
  partial('e', e),
  partial('o', '', 'extends: [e], '),
  builder('k', '', 'useContainer: g, extends: [a, o], '),
];

// A1: the listed transient is replaced, the singleton gets the singleton.
describe('a listed transient that a scoped singleton replaces', () => {
  it('issue program', async () => {
    await accepted(lines(NEEDS_D, A, B, child(SCOPED_SINGLETON), runClosed(READ)), 'd');
  });

  it('captor in the container', async () => {
    await accepted(lines(NEEDS_D, A, child(`${SCOPED_SINGLETON}, { token: S }`, 'a'), runClosed(READ)), 'd');
  });

  it('optional take', async () => {
    await accepted(lines(
      'class S { constructor(readonly d?: D) {} }',
      A,
      partial('b', '{ token: S }'),
      child(SCOPED_SINGLETON),
      runClosed('c.resolve(S).d?.d'),
    ), 'd');
  });

  it('through a plain transient', async () => {
    await accepted(lines(
      'class T { constructor(readonly d: D) {} }',
      'class S { constructor(readonly t: T) {} }',
      partial('a', `${TRANSIENT}, { token: T, lifecycle: 'transient' }`),
      partial('b', '{ token: S }', 'expects: [T], '),
      child(SCOPED_SINGLETON),
      runClosed('c.resolve(S).t.d.d'),
    ), 'd');
  });
});

// A2: what a container or a parent does not end up with is not judged.
describe('a replaced registration', () => {
  it('D replaced by a later partial', async () => {
    await accepted(lines(NEEDS_D, A, B, partial('e', SCOPED_SINGLETON), child('', 'a, b, e'), runClosed(READ)), 'd');
  });

  it('D replaced by a nested partial', async () => {
    await accepted(lines(
      NEEDS_D,
      A,
      B,
      partial('e', SCOPED_SINGLETON),
      partial('outer', '', 'extends: [e], '),
      child('', 'a, b, outer'),
      runClosed(READ),
    ), 'd');
  });

  it('D replaced twice, singleton last', async () => {
    await accepted(lines(
      NEEDS_D,
      A,
      B,
      partial('e', SCOPED_TRANSIENT),
      child(SCOPED_SINGLETON, 'a, b, e'),
      runClosed(READ),
    ), 'd');
  });

  it('S replaced by a safe singleton', async () => {
    await accepted(lines(
      NEEDS_D,
      "class Safe { d = { d: 'safe' }; }",
      A,
      partial('b', '{ token: S }', 'expects: [D], '),
      child('{ token: S, provider: Safe, scoped: true }'),
      runClosed(READ),
    ), 'safe');
  });

  it('replaced in a parent', async () => {
    await accepted(underParent(
      [A, partial('e', SCOPED_SINGLETON), builder('k', '', 'extends: [a, e], ')],
      runClosed(READ, 'c', 'k'),
    ), 'd');
  });

  it('replaced deep in a parent', async () => {
    await accepted(underParent(
      [A, partial('e', SCOPED_SINGLETON), partial('outer', '', 'extends: [e], '), builder('k', '', 'extends: [a, outer], ')],
      runClosed(READ, 'c', 'k'),
    ), 'd');
  });

  it('grandparent, singleton last', async () => {
    await accepted(underParent(
      underGrandparent(TRANSIENT, SCOPED_TRANSIENT, SCOPED_SINGLETON),
      runClosed(READ, 'c', 'k', 'g'),
    ), 'd');
  });
});

// A3 and A4: a disposable transient that stays is refused, once.
describe('a disposable transient that the container ends up with', () => {
  it('nothing replaces D', async () => {
    await refused(lines(NEEDS_D, A, B, child(''), run('1')));
  });

  it.each([
    ['the container', [child(SCOPED_TRANSIENT)]],
    ['a listed partial', [partial('e', SCOPED_TRANSIENT), child('', 'a, b, e')]],
    ['a nested partial', [partial('e', SCOPED_TRANSIENT), partial('outer', '', 'extends: [e], '), child('', 'a, b, outer')]],
    ['replaced twice', [partial('e', SCOPED_SINGLETON), child(SCOPED_TRANSIENT, 'a, b, e')]],
  ])('scoped transient D in %s', async (_where, rest) => {
    await refused(lines(NEEDS_D, A, B, ...rest, run('1')));
  });

  it('S replaced by a scoped S', async () => {
    await refused(lines(
      NEEDS_D,
      A,
      partial('b', '{ token: S }', 'expects: [D], '),
      child(`${AT}{ token: S, scoped: true }`),
      run('1'),
    ));
  });

  it('one of two containers replaces D', async () => {
    await refused(lines(
      NEEDS_D,
      A,
      B,
      builder('c1', SCOPED_SINGLETON, 'extends: [a, b], '),
      builder('c2', '', 'extends: [a, b], '),
      run('1'),
    ), 'c2');
  });

  it('each of two containers replaces D', async () => {
    await refused(lines(
      NEEDS_D,
      A,
      B,
      builder('c1', SCOPED_SINGLETON, 'extends: [a, b], '),
      builder('c2', SCOPED_TRANSIENT, 'extends: [a, b], '),
      run('1'),
    ), 'c2');
  });

  it('grandparent, both transient', async () => {
    await refused(underParent(underGrandparent(SINGLETON, SCOPED_TRANSIENT, SCOPED_TRANSIENT), run('1')));
  });
});

// A5: the singleton is gone, the caller of the transient owns its `D`.
describe('a replaced captor', () => {
  it('S replaced by a transient', async () => {
    await accepted(lines(
      NEEDS_D,
      A,
      partial('b', '{ token: S }', 'expects: [D], '),
      child("{ token: S, lifecycle: 'transient', scoped: true }"),
      runClosed(READ),
    ), 'd', 1);
  });
});

// A6: the same rule refuses what a replacement leaks. These built, and `destroy()` left the `D` open.
describe('a registration that a disposable transient replaces', () => {
  it('nested partial replaces a singleton D', async () => {
    await refused(lines(
      NEEDS_D,
      partial('a', SINGLETON),
      B,
      partial('e', SCOPED_TRANSIENT),
      partial('outer', '', 'extends: [e], '),
      child('', 'a, b, outer'),
      run('1'),
    ));
  });

  it('nested partial replaces a plain T', async () => {
    await refused(lines(
      'class T {}',
      'class Mine { constructor(readonly d: D) {} }',
      'class S { constructor(readonly t: T) {} }',
      partial('a', `${TRANSIENT}, { token: T, lifecycle: 'transient' }`),
      partial('b', CAPTOR, 'expects: [T], '),
      partial('e', "{ token: T, provider: Mine, lifecycle: 'transient', scoped: true }", 'expects: [D], '),
      partial('outer', '', 'extends: [e], '),
      child('', 'a, b, outer'),
      run('1'),
    ));
  });

  it('parent replaces its singleton D', async () => {
    await refused(underParent(
      [partial('a', SINGLETON), partial('e', SCOPED_TRANSIENT), builder('k', '', 'extends: [a, e], ')],
      run('1'),
    ));
  });

  it('grandparent, transient last', async () => {
    await refused(underParent(underGrandparent(SINGLETON, SCOPED_SINGLETON, SCOPED_TRANSIENT), run('1')));
  });
});

// A7: a partial that holds both is judged by itself, whatever a container replaces.
describe('a partial that holds the captor and the transient', () => {
  it('D and S in one partial', async () => {
    await refused(lines(NEEDS_D, partial('p', `${TRANSIENT}, ${CAPTOR}`), child(SCOPED_SINGLETON, 'p'), run('1')), 'p');
  });
});
