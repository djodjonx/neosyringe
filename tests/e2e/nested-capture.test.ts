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
class D { d = 'd'; dispose() {} }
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
