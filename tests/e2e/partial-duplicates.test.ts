/**
 * #578: the check reports the duplicates between partials, and the parent tokens a partial registers, that every build refuses.
 * Each refused program is checked and built; each accepted one is built and run. Needs `pnpm build`.
 */
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { executeFixture } from './helpers/execute-fixture';
import { closeView, openProgramView, projectOf } from './helpers/program-view';

// The built analyzer, as the built plugin reads it.
const { Analyzer, fixHintOfError } = await import('../../packages/core/dist/analyzer/index.mjs' as string) as typeof import('@djodjonx/neosyringe-core/analyzer');

const FILE = path.join(process.cwd(), 'tests/e2e/fixtures/t00-program.ts');
const TSCONFIG = path.join(process.cwd(), 'tests/e2e/fixtures/tsconfig.harness.json');

/** Marks the `token` an error must sit on: it is written right before it. */
const AT = '/*!*/';

const HEAD = `import { declareContainerTokens, defineBuilderConfig, definePartialConfig, useInterface } from '@djodjonx/neosyringe';
interface I { tag: string }
class X implements I { tag = 'x'; }
class Y implements I { tag = 'y'; }
class Z implements I { tag = 'z'; }
class A { tag = 'a'; }
class B { tag = 'b'; }
`;

interface Refusal {
  start: number;
  line: number;
  code: string | undefined;
  message: string;
  reason: string | undefined;
  fix: string | undefined;
}

function program(body: string): string {
  return `${HEAD}${body}\n`;
}

function check(source: string): Refusal[] {
  const view = openProgramView({ files: { [FILE]: source }, options: projectOf(TSCONFIG).options });
  try {
    return new Analyzer(view, { root: process.cwd(), validation: 'strict' }).extractAllErrors().map((error) => ({
      start: error.origin.start,
      line: error.line + 1,
      code: error.code,
      message: error.message,
      reason: error.context?.reason,
      fix: fixHintOfError(error),
    }));
  } finally {
    closeView(view);
  }
}

/** The refusals of the marked registrations of a source, in the order of the marks. */
function atMarks(source: string, refusal: Omit<Refusal, 'start' | 'line'>): Refusal[] {
  const found: Refusal[] = [];
  for (let at = source.indexOf(AT); at !== -1; at = source.indexOf(AT, at + 1)) {
    found.push({ start: at + AT.length, line: source.slice(0, at).split('\n').length, ...refusal });
  }
  return found;
}

/** The fix names an interface token by its interface. */
const named = (token: string): string => token.replace(/^useInterface<(.*)>\(\)$/, '$1');

const inPartial = (source: string, partial: string, token = 'A'): Refusal[] => atMarks(source, {
  code: 'NEO_DUPLICATE_PROVIDER',
  message: `Duplicate registration: '${token}' is already registered in partial '${partial}'.`,
  reason: undefined,
  fix: `Keep one declaration of '${named(token)}': remove the duplicate.`,
});

/** #577: a token registered with and without multi says to add it, whichever entry comes first. */
const mixedInPartial = (source: string, partial: string): Refusal[] => inPartial(source, partial).map((refusal) => ({
  ...refusal,
  reason: 'mixed-multi',
  fix: "Add multi: true to every registration of 'A' that lacks it.",
}));

const inParent = (source: string, token = 'A'): Refusal[] => atMarks(source, {
  code: 'NEO_DUPLICATE_PROVIDER',
  message: `Duplicate registration: '${token}' is already registered in parent container 'k'.`,
  reason: 'parent-override',
  fix: `Remove the duplicate registration of '${named(token)}', or add scoped: true to override the token of the parent.`,
});

/** The check gives exactly `expected`, and the build stops with the same message. */
async function refused(cases: ReadonlyArray<{ source: string; expected: Refusal[] }>): Promise<void> {
  expect(cases.map(({ source }) => check(source))).toEqual(cases.map(({ expected }) => expected));
  for (const { source, expected } of cases) {
    const built = await executeFixture(source);
    expect(built.phase).toBe('build');
    expect(built.phase === 'build' ? built.diagnostic : '').toContain(expected[0].message);
  }
}

/** The check gives nothing, and the built program runs and answers `value`. */
async function accepted(source: string, value: unknown): Promise<void> {
  expect(check(source)).toEqual([]);
  expect(await executeFixture(source)).toEqual({ phase: 'ok', value, transformed: true });
}

const run = (expression: string): string => `export function run() { return ${expression}; }`;
const partial = (name: string, registrations: string, more = ''): string =>
  `const ${name} = definePartialConfig({ ${more}injections: [${registrations}] });`;
const builder = (name: string, registrations: string, more = ''): string =>
  `const ${name} = defineBuilderConfig({ name: '${name}', ${more}injections: [${registrations}] });`;
const lines = (...written: string[]): string => program(written.join('\n'));

const ONE = '{ token: A }';
const MARKED = `{ ${AT}token: A }`;
const MULTI = '{ token: A, multi: true }';
const SCOPED = '{ token: A, scoped: true }';
const marked = (registration: string): string => registration.replace('token:', `${AT}token:`);
const iface = (provider: string, more = ''): string => `{ token: useInterface<I>(), provider: ${provider}${more} }`;

/** Two partials, one after the other, then the builder that extends both. */
const pair = (first: string, second: string, list = 'p1, p2'): string =>
  lines(partial('p1', first), partial('p2', second), builder('c', '', `extends: [${list}], `), run('1'));

describe('duplicates between partials', () => {
  it('same twice', async () => {
    const source = pair(ONE, MARKED);
    await refused([{ source, expected: inPartial(source, 'p1') }]);
  });

  it('listed twice', async () => {
    const source = lines(partial('p1', MARKED), builder('c', '', 'extends: [p1, p1], '), run('1'));
    await refused([{ source, expected: inPartial(source, 'p1') }]);
  });

  it('plain after scoped', async () => {
    const source = pair(SCOPED, MARKED);
    await refused([{ source, expected: inPartial(source, 'p1') }]);
  });

  it('multi mixed', async () => {
    const sources = [
      pair(MULTI, MARKED),
      pair(ONE, marked(MULTI)),
      lines(partial('p1', MULTI), builder('c', MARKED, 'extends: [p1], '), run('1')),
      lines(partial('p1', ONE), builder('c', marked(MULTI), 'extends: [p1], '), run('1')),
    ];
    await refused(sources.map((source) => ({ source, expected: mixedInPartial(source, 'p1') })));
  });

  it('multi, scoped partial', async () => {
    const sources = [pair(MULTI, marked(SCOPED)), pair(SCOPED, marked(MULTI))];
    await refused(sources.map((source) => ({ source, expected: mixedInPartial(source, 'p1') })));
  });

  it('multi, scoped builder', async () => {
    const source = lines(partial('p1', MULTI), builder('c', marked(SCOPED), 'extends: [p1], '), run('1'));
    await refused([{ source, expected: mixedInPartial(source, 'p1') }]);
  });

  it('single, scoped multi', async () => {
    const scopedMulti = '{ token: A, multi: true, scoped: true }';
    const sources = [
      lines(partial('p1', ONE), builder('c', marked(scopedMulti), 'extends: [p1], '), run('1')),
      pair(ONE, marked(scopedMulti)),
    ];
    await refused(sources.map((source) => ({ source, expected: mixedInPartial(source, 'p1') })));
  });

  it('p0', async () => {
    const source = lines(partial('p0', ONE), partial('p1', MARKED, 'extends: [p0], '), builder('c', '', 'extends: [p1], '), run('1'));
    await refused([{ source, expected: inPartial(source, 'p0') }]);
  });

  it('diamond', async () => {
    const source = lines(
      partial('p0', MARKED),
      partial('p1', '', 'extends: [p0], '),
      partial('p2', '', 'extends: [p0], '),
      builder('c', '', 'extends: [p1, p2], '),
      run('1'),
    );
    await refused([{ source, expected: inPartial(source, 'p0') }]);
  });

  it('via p1', async () => {
    const source = lines(partial('p0', ONE), partial('p1', '', 'extends: [p0], '), builder('c', MARKED, 'extends: [p1], '), run('1'));
    await refused([{ source, expected: inPartial(source, 'p0') }]);
  });

  it('deep parent', async () => {
    const source = lines(
      partial('p0', ONE),
      partial('p1', '', 'extends: [p0], '),
      builder('k', '', 'extends: [p1], '),
      builder('c', MARKED, 'useContainer: k, '),
      run('1'),
    );
    await refused([{ source, expected: inParent(source) }]);
  });

  it('parent', async () => {
    const child = builder('c', '', 'useContainer: k, extends: [p], ');
    const own = lines(builder('k', ONE), partial('p', MARKED), child, run('1'));
    const fromPartial = lines(partial('kp', ONE), builder('k', '', 'extends: [kp], '), partial('p', MARKED), child, run('1'));
    const declared = lines('const k = declareContainerTokens<{ A: A }>({ resolve: () => new A() });', partial('p', MARKED), child, run('1'));
    const value = "{ token: useInterface<I>(), useValue: { tag: 'v' } }";
    const useValue = lines(builder('k', value), partial('p', marked(value)), child, run('1'));
    await refused([
      { source: own, expected: inParent(own) },
      { source: fromPartial, expected: inParent(fromPartial) },
      { source: declared, expected: inParent(declared) },
      { source: useValue, expected: inParent(useValue, 'useInterface<I>()') },
    ]);
  });

  it('parent multi', async () => {
    const own = lines(builder('k', MULTI), builder('c', MARKED, 'useContainer: k, '), run('1'));
    const folded = lines(builder('k', MULTI), partial('p', MARKED), builder('c', '', 'useContainer: k, extends: [p], '), run('1'));
    await refused([own, folded].map((source) => ({ source, expected: inParent(source) })));
  });

  it('scoped second', async () => {
    const overridden = lines(
      partial('p1', iface('X')),
      partial('p2', iface('Y', ', scoped: true')),
      builder('c', '', 'extends: [p1, p2], '),
      run('c.resolve(useInterface<I>()).tag'),
    );
    await accepted(overridden, 'y');
    const twin = pair(SCOPED, MARKED);
    await refused([{ source: twin, expected: inPartial(twin, 'p1') }]);
  });

  it('scoped winner', async () => {
    const parent = builder('k', iface('X'));
    const answer = run('c.resolve(useInterface<I>()).tag');
    const scopedPartial = lines(parent, partial('p', iface('Y', ', scoped: true')), builder('c', '', 'useContainer: k, extends: [p], '), answer);
    const replacedByPartial = lines(
      parent,
      partial('p1', iface('Y')),
      partial('p2', iface('Z', ', scoped: true')),
      builder('c', '', 'useContainer: k, extends: [p1, p2], '),
      answer,
    );
    const replacedByBuilder = lines(
      parent,
      partial('p', iface('Y')),
      builder('c', iface('Z', ', scoped: true'), 'useContainer: k, extends: [p], '),
      answer,
    );
    await accepted(scopedPartial, 'y');
    await accepted(replacedByPartial, 'z');
    await accepted(replacedByBuilder, 'z');
    const twin = lines(parent, partial('p', marked(iface('Y'))), builder('c', '', 'useContainer: k, extends: [p], '), answer);
    await refused([{ source: twin, expected: inParent(twin, 'useInterface<I>()') }]);
  });

  it('closed private', async () => {
    const closed = builder('k', `${ONE}, { token: B }`, "optimization: { mode: 'closed', roots: [B] }, ");
    const child = builder('c', '', 'useContainer: k, extends: [p], ');
    await accepted(lines(closed, partial('p', ONE), child, run('c.resolve(A).tag')), 'a');
    const twin = lines(closed, partial('p', `{ ${AT}token: B }`), child, run('1'));
    await refused([{ source: twin, expected: inParent(twin, 'B') }]);
  });

  it('useValue', async () => {
    const value = (tag: string, more = ''): string => `{ token: useInterface<I>(), useValue: { tag: '${tag}' }${more} }`;
    const all = run('c.resolveAll(useInterface<I>()).map((item) => item.tag).join()');
    const one = run('c.resolve(useInterface<I>()).tag');
    const both = builder('c', '', 'extends: [p1, p2], ');
    await accepted(lines(partial('p1', value('1')), partial('p2', value('2')), both, one), '2');
    await accepted(lines(partial('p1', iface('X', ', multi: true')), partial('p2', iface('Y', ', multi: true')), both, all), 'x,y');
    await accepted(
      lines(builder('k', iface('X')), partial('p', iface('Y', ', multi: true')), builder('c', '', 'useContainer: k, extends: [p], '), all),
      'y',
    );
    const twin = lines(partial('p1', value('1')), partial('p2', marked(iface('Y'))), both, one);
    await refused([{ source: twin, expected: inPartial(twin, 'p1', 'useInterface<I>()') }]);
  });

  it('one removed', async () => {
    const twice = pair(ONE, MARKED);
    await refused([{ source: twice, expected: inPartial(twice, 'p1') }]);
    await accepted(lines(partial('p1', ONE), partial('p2', ''), builder('c', '', 'extends: [p1, p2], '), run('c.resolve(A).tag')), 'a');
  });
});
