/**
 * #638 (MG-68): a disposable transient a nested partial captures is refused as for a listed partial. Each refused program is
 * checked and built; each accepted one is built and run. Needs `pnpm build`.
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
class Z { z = 'z'; }
`;

const lines = (...written: string[]): string => `${HEAD}${written.join('\n')}\n`;
const partial = (name: string, registrations: string, more = ''): string =>
  `const ${name} = definePartialConfig({ ${more}injections: [${registrations}] });`;
const builder = (name: string, registrations: string, more = ''): string =>
  `const ${name} = defineBuilderConfig({ name: '${name}', ${more}injections: [${registrations}] });`;
const run = (expression: string): string => `export function run() { return ${expression}; }`;

/** `inner`, then `outer` that extends it: the registrations of `inner` are nested for a builder that extends `outer`. */
const nested = (registrations: string, more = ''): string[] =>
  [partial('inner', registrations, more), partial('outer', '', 'extends: [inner], ')];
const EXTENDS_OUTER = 'extends: [outer], ';

/** A transient the caller owns, and a singleton that keeps it. */
const TRANSIENT = "{ token: D, lifecycle: 'transient' }";
const NEEDS_D = 'class S { constructor(readonly d: D) {} }';
const MAY_NEED_D = 'class S { constructor(readonly d?: D) {} }';
const CAPTOR = `${AT}{ token: S }`;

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

/** The places of the marks of a source, in order. */
function marks(source: string): Array<{ line: number; column: number }> {
  return source.split('\n').flatMap((text, index) => {
    const found: Array<{ line: number; column: number }> = [];
    for (let at = text.indexOf(AT); at !== -1; at = text.indexOf(AT, at + 1)) found.push({ line: index + 1, column: at + AT.length + 1 });
    return found;
  });
}

/** The check gives one capture of `D` per mark, and the build stops on it, at the same place with the same text. */
async function refused(source: string, ...singletons: string[]): Promise<void> {
  const expected = marks(source).map((place, index) => ({
    ...place,
    code: 'NEO_DISPOSABLE_TRANSIENT_CAPTURED',
    message: `NEO_DISPOSABLE_TRANSIENT_CAPTURED: container 'c' singleton '${singletons[index] ?? 'S'}' captures disposable transient 'D'. ${MESSAGE}`,
  }));
  expect(check(source)).toEqual(expected);
  const built = await executeFixture(source);
  const diagnostic = built.phase === 'build' ? built.diagnostic : JSON.stringify(built);
  expect(diagnostic).toContain(`t00-program.ts:${expected[0]!.line}:${expected[0]!.column} error NEO_DISPOSABLE_TRANSIENT_CAPTURED`);
  expect(diagnostic).toContain(expected[0]!.message);
}

/** The check gives nothing, and the built program runs, answers `value` and closes every `D` it built. */
async function accepted(source: string, value: unknown): Promise<void> {
  expect(check(source)).toEqual([]);
  expect(await executeFixture(source)).toEqual({ phase: 'ok', value: [value, 0], transformed: true });
}

/** Reads `expression`, destroys `c`, and answers what was read with the number of `D` left open. */
const runClosed = (expression: string): string =>
  `export async function run() { const read = ${expression}; await c.destroy(); return [read, D.open]; }`;

describe('a disposable transient captured by a nested partial', () => {
  // A1: the program of the issue.
  it('issue program', async () => {
    await refused(lines(
      NEEDS_D,
      partial('a', TRANSIENT),
      ...nested(CAPTOR, 'expects: [D], '),
      builder('c', '', 'extends: [a, outer], '),
      run('1'),
    ));
  });

  it('transient in outer', async () => {
    await refused(lines(
      NEEDS_D,
      partial('inner', CAPTOR, 'expects: [D], '),
      partial('outer', TRANSIENT, 'extends: [inner], '),
      builder('c', '', EXTENDS_OUTER),
      run('1'),
    ));
  });

  it('transient in container', async () => {
    await refused(lines(NEEDS_D, ...nested(CAPTOR, 'expects: [D], '), builder('c', TRANSIENT, EXTENDS_OUTER), run('1')));
  });

  it('transient in parent', async () => {
    await refused(lines(
      NEEDS_D,
      ...nested(CAPTOR, 'expects: [D], '),
      builder('k', TRANSIENT),
      builder('c', '', 'useContainer: k, extends: [outer], '),
      run('1'),
    ));
  });

  it('closed root optional take', async () => {
    await refused(lines(
      MAY_NEED_D,
      ...nested(CAPTOR),
      builder('k', TRANSIENT, "optimization: { mode: 'closed', roots: [D] }, "),
      builder('c', '', 'useContainer: k, extends: [outer], '),
      run('1'),
    ));
  });

  it('through a plain transient', async () => {
    await refused(lines(
      'class T { constructor(readonly d: D) {} }',
      'class S { constructor(readonly t: T) {} }',
      partial('a', TRANSIENT),
      ...nested(`${CAPTOR}, { token: T, lifecycle: 'transient' }`, 'expects: [D], '),
      builder('c', '', 'extends: [a, outer], '),
      run('1'),
    ));
  });

  it('nested optional take', async () => {
    await refused(lines(MAY_NEED_D, partial('a', TRANSIENT), ...nested(CAPTOR), builder('c', '', 'extends: [a, outer], '), run('1')));
  });

  it('nested all take', async () => {
    await refused(lines(
      'class S { constructor(readonly n: number) {} }',
      partial('a', "{ token: D, lifecycle: 'transient', multi: true }"),
      ...nested(`${AT}{ token: S, useFactory: true, provider: (r) => new S(r.resolveAll(D).length), dependencies: [{ all: D }] }`, 'expects: [D], '),
      builder('c', '', 'extends: [a, outer], '),
      run('1'),
    ));
  });

  it('nested factory take', async () => {
    await refused(lines(
      NEEDS_D,
      partial('a', TRANSIENT),
      ...nested(`${AT}{ token: S, useFactory: true, provider: (r) => new S(r.resolve(D)), dependencies: [D] }`, 'expects: [D], '),
      builder('c', '', 'extends: [a, outer], '),
      run('1'),
    ));
  });

  it('container optional take', async () => {
    await refused(lines(MAY_NEED_D, ...nested(TRANSIENT), builder('c', CAPTOR, EXTENDS_OUTER), run('1')));
  });

  it('listed optional take', async () => {
    await refused(lines(
      MAY_NEED_D,
      partial('low', TRANSIENT),
      partial('outer', CAPTOR, 'extends: [low], '),
      builder('c', '', EXTENDS_OUTER),
      run('1'),
    ));
  });

  it('parent optional take', async () => {
    await refused(lines(
      MAY_NEED_D,
      ...nested(TRANSIENT),
      builder('k', '', EXTENDS_OUTER),
      builder('c', CAPTOR, 'useContainer: k, '),
      run('1'),
    ));
  });

  // A4: a transient of a parent is built by the parent, which gives it what it keeps to itself.
  it('through a transient of a closed parent', async () => {
    await refused(lines(
      'class T { constructor(readonly d: D) {} }',
      'class S { constructor(readonly t: T) {} }',
      ...nested(CAPTOR, 'expects: [T], '),
      builder('k', `${TRANSIENT}, { token: T, lifecycle: 'transient' }`, "optimization: { mode: 'closed', roots: [T] }, "),
      builder('c', '', 'useContainer: k, extends: [outer], '),
      run('1'),
    ));
  });

  // A4: T is the parent's own, D sits in a nested partial of that parent.
  const T_AND_S = ['class T { constructor(readonly d: D) {} }', 'class S { constructor(readonly t: T) {} }'];
  const PLAIN_T = "{ token: T, lifecycle: 'transient' }";
  const LOW = (registrations: string): string[] => [partial('low', registrations), partial('high', '', 'extends: [low], ')];
  const CHILD = builder('c', '', 'useContainer: k, extends: [outer], ');

  it('through a transient of a parent, D in its nested partial', async () => {
    await refused(lines(
      ...T_AND_S,
      ...LOW(TRANSIENT),
      ...nested(CAPTOR, 'expects: [T], '),
      builder('k', PLAIN_T, 'extends: [high], '),
      CHILD,
      run('1'),
    ));
  });

  it('through a transient of a nested partial of a parent', async () => {
    await refused(lines(
      ...T_AND_S,
      ...LOW(`${PLAIN_T}, ${TRANSIENT}`),
      ...nested(CAPTOR, 'expects: [T], '),
      builder('k', '', 'extends: [high], '),
      CHILD,
      run('1'),
    ));
  });

  // The parent builds its transient on its own registrations: what the child replaces does not reach it.
  it('a transient of a parent keeps its D, the child registers a singleton', async () => {
    await refused(lines(
      ...T_AND_S,
      ...nested(CAPTOR, 'expects: [T], '),
      builder('k', `${TRANSIENT}, ${PLAIN_T}`),
      builder('c', '{ token: D, scoped: true }', 'useContainer: k, extends: [outer], '),
      run('1'),
    ));
  });

  it('a transient of a parent reaches its own registration of a token the child replaces', async () => {
    await refused(lines(
      'class T {}',
      'class Own { constructor(readonly d: D) {} }',
      'class U { constructor(readonly t: T) {} }',
      'class Mine { constructor(readonly u: U) {} }',
      'class S { constructor(readonly t: T) {} }',
      ...nested(CAPTOR, 'expects: [T], '),
      builder('k', `${TRANSIENT}, { token: T, provider: Own, lifecycle: 'transient' }, { token: U, lifecycle: 'transient' }`),
      builder('c', "{ token: T, provider: Mine, lifecycle: 'transient', scoped: true }", 'useContainer: k, extends: [outer], '),
      run('1'),
    ));
  });

  it('a listed captor, through a transient of a nested partial of a parent', async () => {
    await refused(lines(
      ...T_AND_S,
      ...nested(`${TRANSIENT}, ${PLAIN_T}`),
      builder('k', '', EXTENDS_OUTER),
      builder('c', `{ token: D, scoped: true }, ${CAPTOR}`, 'useContainer: k, '),
      run('1'),
    ));
  });

  // A listed captor walks a parent's transient: what the registry lacks, that parent may still keep in a nested partial.
  const CLOSED_T = "optimization: { mode: 'closed', roots: [T] }, ";
  const LISTED_CHILD = builder('c', CAPTOR, 'useContainer: k, ');

  it('a listed captor, through a transient of a closed parent, D from the parent above', async () => {
    await refused(lines(
      ...T_AND_S,
      ...LOW(TRANSIENT),
      builder('g', '', 'extends: [high], '),
      builder('k', PLAIN_T, `useContainer: g, ${CLOSED_T}`),
      LISTED_CHILD,
      run('1'),
    ));
  });

  it('a listed captor, through a transient of a closed parent, D in its nested partial', async () => {
    await refused(lines(
      ...T_AND_S,
      ...LOW(TRANSIENT),
      builder('k', PLAIN_T, `extends: [high], ${CLOSED_T}`),
      LISTED_CHILD,
      run('1'),
    ));
  });

  it('a listed captor, the D of the parent wins over a nested one of the child', async () => {
    await refused(lines(
      ...T_AND_S,
      ...LOW(TRANSIENT),
      ...nested('{ token: D, scoped: true }'),
      builder('k', PLAIN_T, 'extends: [high], '),
      builder('c', CAPTOR, 'useContainer: k, extends: [outer], '),
      run('1'),
    ));
  });

  // The child builds the T its nested partial replaces: its D is the one S keeps.
  it('a listed captor, a nested partial of the child replaces the transient of the parent', async () => {
    await refused(lines(
      'class T { constructor(readonly d?: D) {} }',
      'class Mine { constructor(readonly d: D) {} }',
      'class S { constructor(readonly t: T) {} }',
      ...nested(`{ token: T, provider: Mine, lifecycle: 'transient', scoped: true }, ${TRANSIENT}`),
      builder('k', "{ token: T, lifecycle: 'transient' }"),
      builder('c', CAPTOR, 'useContainer: k, extends: [outer], '),
      run('1'),
    ));
  });

  // A8: the replaced singleton of the pair is not there any more, the other one is judged.
  it('replaced captor beside a judged one', async () => {
    await refused(lines(
      NEEDS_D,
      'class Judged { constructor(readonly d: D) {} }',
      partial('a', TRANSIENT),
      ...nested(`{ token: S }, ${AT}{ token: Judged }`, 'expects: [D], '),
      builder('c', "{ token: S, lifecycle: 'transient', scoped: true }", 'extends: [a, outer], '),
      run('1'),
    ), 'Judged');
  });
});

// A9: what a nested partial does with no leak builds and runs, as before.
describe('a nested partial that captures no disposable transient', () => {
  const CLOSED_Z = (registrations: string, more = ''): string =>
    builder('k', `{ token: Z }, ${registrations}`, `${more}optimization: { mode: 'closed', roots: [Z] }, `);
  const EMPTY = 'c.resolve(S).d?.d ?? null';

  it('nested singleton D', async () => {
    await accepted(lines(NEEDS_D, ...nested('{ token: D }, { token: S }'), builder('c', '', EXTENDS_OUTER), runClosed('c.resolve(S).d.d')), 'd');
  });

  it('nested transient captor', async () => {
    await accepted(lines(
      NEEDS_D,
      ...nested(`{ token: S, lifecycle: 'transient' }, ${TRANSIENT}`),
      builder('c', '', EXTENDS_OUTER),
      runClosed('((s) => (s.d.dispose(), s.d.d))(c.resolve(S))'),
    ), 'd');
  });

  it('nested captor replaced by a scoped transient', async () => {
    await accepted(lines(
      NEEDS_D,
      partial('a', TRANSIENT),
      ...nested('{ token: S }', 'expects: [D], '),
      builder('c', "{ token: S, lifecycle: 'transient', scoped: true }", 'extends: [a, outer], '),
      runClosed('typeof c.resolve'),
    ), 'function');
  });

  it('nested transient D replaced by a scoped singleton', async () => {
    await accepted(lines(
      NEEDS_D,
      ...nested(TRANSIENT),
      builder('c', '{ token: D, scoped: true }, { token: S }', EXTENDS_OUTER),
      runClosed('c.resolve(S).d.d'),
    ), 'd');
  });

  it('unextended partial', async () => {
    await accepted(lines(
      NEEDS_D,
      partial('a', TRANSIENT),
      ...nested('{ token: S }', 'expects: [D], '),
      builder('c', '{ token: Z }', 'extends: [a], '),
      runClosed('c.resolve(Z).z'),
    ), 'z');
  });

  it('nested captor, listed D replaced by a scoped singleton', async () => {
    await accepted(lines(
      NEEDS_D,
      partial('a', TRANSIENT),
      ...nested('{ token: S }', 'expects: [D], '),
      builder('c', '{ token: D, scoped: true }', 'extends: [a, outer], '),
      runClosed('c.resolve(S).d.d'),
    ), 'd');
  });

  // The parent builds T on its own D: the disposable transient D of the child never reaches S.
  const KEPT = [
    'class T { constructor(readonly d: D) {} }',
    'class S { constructor(readonly t: T) {} }',
  ];
  const PARENT_SINGLE = "{ token: D }, { token: T, lifecycle: 'transient' }";
  const CHILD_D = "{ token: D, lifecycle: 'transient', scoped: true }";
  const bothClosed = 'export async function run() { const read = c.resolve(S).t.d === k.resolve(D); '
    + 'await c.destroy(); await k.destroy(); return [read, D.open]; }';

  it('nested captor, a transient of a parent keeps its singleton D', async () => {
    await accepted(lines(
      ...KEPT,
      ...nested('{ token: S }', 'expects: [T], '),
      builder('k', PARENT_SINGLE),
      builder('c', CHILD_D, 'useContainer: k, extends: [outer], '),
      bothClosed,
    ), true);
  });

  it('listed captor, a transient of a nested partial of a parent keeps its singleton D', async () => {
    await accepted(lines(
      ...KEPT,
      ...nested(PARENT_SINGLE),
      builder('k', '', EXTENDS_OUTER),
      builder('c', `${CHILD_D}, { token: S }`, 'useContainer: k, '),
      bothClosed,
    ), true);
  });

  it('listed captor, a transient a closed parent keeps in a nested partial takes its own singleton D', async () => {
    await accepted(lines(
      'class V { constructor(readonly d: D) {} }',
      'class T { constructor(readonly v: V) {} }',
      'class S { constructor(readonly t: T) {} }',
      partial('low', "{ token: D }, { token: V, lifecycle: 'transient' }"),
      partial('high', '', 'extends: [low], '),
      builder('k', "{ token: T, lifecycle: 'transient' }", "extends: [high], optimization: { mode: 'closed', roots: [T] }, "),
      builder('c', `${CHILD_D}, { token: S }`, 'useContainer: k, '),
      'export async function run() { const read = c.resolve(S).t.v.d.d; await c.destroy(); await k.destroy(); return [read, D.open]; }',
    ), 'd');
  });

  it('nested captor takes what a closed parent does not export from its own parent', async () => {
    await accepted(lines(
      MAY_NEED_D,
      ...nested('{ token: S }'),
      builder('g', TRANSIENT),
      CLOSED_Z('', 'useContainer: g, '),
      builder('c', '', 'useContainer: k, extends: [outer], '),
      runClosed(EMPTY),
    ), null);
  });

  it('nested captor takes what a closed parent keeps to itself', async () => {
    await accepted(lines(
      MAY_NEED_D,
      ...nested('{ token: S }'),
      CLOSED_Z(TRANSIENT),
      builder('c', '', 'useContainer: k, extends: [outer], '),
      runClosed(EMPTY),
    ), null);
  });

  it('nested captor takes what a closed parent keeps in a nested partial', async () => {
    await accepted(lines(
      MAY_NEED_D,
      partial('low', TRANSIENT),
      partial('high', '', 'extends: [low], '),
      ...nested('{ token: S }'),
      CLOSED_Z('', 'extends: [high], '),
      builder('c', '', 'useContainer: k, extends: [outer], '),
      runClosed(EMPTY),
    ), null);
  });

  it('child captor takes what a closed parent keeps in a nested partial', async () => {
    await accepted(lines(
      MAY_NEED_D,
      ...nested(TRANSIENT),
      CLOSED_Z('', EXTENDS_OUTER),
      builder('c', '{ token: S }', 'useContainer: k, '),
      runClosed(EMPTY),
    ), null);
  });
});

// A listed partial is judged as before, but for what the container replaces (#654).
describe('a disposable transient captured by a listed partial', () => {
  it('listed replaced transient is accepted', async () => {
    await accepted(lines(
      NEEDS_D,
      partial('a', TRANSIENT),
      partial('b', '{ token: S }', 'expects: [D], '),
      builder('c', '{ token: D, scoped: true }', 'extends: [a, b], '),
      runClosed('c.resolve(S).d.d'),
    ), 'd');
  });
});
