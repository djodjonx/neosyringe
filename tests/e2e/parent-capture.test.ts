/**
 * #653 (MG-69): a transient a parent registers is judged on what that parent is given, whoever the captor is. Each refused
 * program is checked and built; each accepted one is built and run. Needs `pnpm build`.
 */
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { executeFixture } from './helpers/execute-fixture';
import { closeView, openProgramView, projectOf } from './helpers/program-view';
import { bundleApp } from './helpers/t21-bundle';

// The built analyzer, as the built plugin reads it.
const { Analyzer } = await import('../../packages/core/dist/analyzer/index.mjs' as string) as typeof import('@djodjonx/neosyringe-core/analyzer');

const FILE = path.join(process.cwd(), 'tests/e2e/fixtures/t00-program.ts');
/** A second file of a program, beside `FILE`: it imports it as `./t00-shared`. */
const SHARED = path.join(process.cwd(), 'tests/e2e/fixtures/t00-shared.ts');
const TSCONFIG = path.join(process.cwd(), 'tests/e2e/fixtures/tsconfig.harness.json');

/** Marks where the error must sit: it is written right before it. */
const AT = '/*!*/';

const HEAD = `import { defineBuilderConfig, definePartialConfig } from '@djodjonx/neosyringe';
class D { static open = 0; d = 'd'; constructor() { D.open += 1; } dispose() { D.open -= 1; } }
class T { constructor(readonly d: D) {} }
class S { constructor(readonly t: T) {} }
`;

const lines = (...written: string[]): string => `${HEAD}${written.join('\n')}\n`;
const partial = (name: string, registrations: string, more = ''): string =>
  `const ${name} = definePartialConfig({ ${more}injections: [${registrations}] });`;
const builder = (name: string, registrations: string, more = ''): string =>
  `const ${name} = defineBuilderConfig({ name: '${name}', ${more}injections: [${registrations}] });`;
const run = 'export function run() { return 1; }';

const TRANSIENT_D = "{ token: D, lifecycle: 'transient' }";
const TRANSIENT_T = "{ token: T, lifecycle: 'transient' }";
const SINGLE_D = '{ token: D }';
const SCOPED_D = '{ token: D, scoped: true }';
const SCOPED_TRANSIENT_D = "{ token: D, lifecycle: 'transient', scoped: true }";
const CAPTOR = `${AT}{ token: S }`;
const closedOn = (root: string): string => `optimization: { mode: 'closed', roots: [${root}] }, `;

const MESSAGE = "NEO_DISPOSABLE_TRANSIENT_CAPTURED: container 'c' singleton 'S' captures disposable transient 'D'. A transient is "
  + 'owned by the caller and is never closed by the container. Register it as a singleton, or construct it inside the singleton '
  + "and close it from that service's own dispose.";

function check(source: string, others: Record<string, string> = {}) {
  const view = openProgramView({ files: { [FILE]: source, ...others }, options: projectOf(TSCONFIG).options });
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

/** The one error of a refused program: the capture of `D` at the mark, through `chain`. */
const capture = (source: string, chain = ['S', 'T', 'D']) =>
  [{ ...mark(source), code: 'NEO_DISPOSABLE_TRANSIENT_CAPTURED', message: MESSAGE, chain }];

/** The check gives one capture, `S -> T -> D` at the mark, and the build stops on it, at the same place with the same text. */
async function refused(source: string, chain?: string[]): Promise<void> {
  const place = mark(source);
  expect(check(source)).toEqual(capture(source, chain));
  const built = await executeFixture(source);
  const diagnostic = built.phase === 'build' ? built.diagnostic : JSON.stringify(built);
  expect(diagnostic).toContain(`t00-program.ts:${place.line}:${place.column} error NEO_DISPOSABLE_TRANSIENT_CAPTURED`);
  expect(diagnostic).toContain(MESSAGE);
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

describe('a disposable transient a parent gives to its transient', () => {
  it('issue program, chain S T D', async () => {
    await refused(lines(
      builder('k', `${TRANSIENT_D}, ${TRANSIENT_T}`),
      builder('c', `${SCOPED_D}, ${CAPTOR}`, 'useContainer: k, '),
      run,
    ));
  });

  it('S in a listed partial', async () => {
    await refused(lines(
      partial('p', CAPTOR, 'expects: [T], '),
      builder('k', `${TRANSIENT_D}, ${TRANSIENT_T}`),
      builder('c', SCOPED_D, 'useContainer: k, extends: [p], '),
      run,
    ));
  });

  it('scoped D and S in a listed partial', async () => {
    await refused(lines(
      partial('p', `${SCOPED_D}, ${CAPTOR}`, 'expects: [T], '),
      builder('k', `${TRANSIENT_D}, ${TRANSIENT_T}`),
      builder('c', '', 'useContainer: k, extends: [p], '),
      run,
    ));
  });

  it('D and T in a listed partial of the parent', async () => {
    await refused(lines(
      partial('low', `${TRANSIENT_D}, ${TRANSIENT_T}`),
      builder('k', '', 'extends: [low], '),
      builder('c', `${SCOPED_D}, ${CAPTOR}`, 'useContainer: k, '),
      run,
    ));
  });

  it('grandparent D replaced by a singleton', async () => {
    await refused(lines(
      builder('g', `${TRANSIENT_D}, ${TRANSIENT_T}`),
      builder('k', SCOPED_D, 'useContainer: g, '),
      builder('c', CAPTOR, 'useContainer: k, '),
      run,
    ));
  });

  it('scoped transient D of the parent replaced by the child', async () => {
    await refused(lines(
      builder('g', SINGLE_D),
      builder('k', `${SCOPED_TRANSIENT_D}, ${TRANSIENT_T}`, 'useContainer: g, '),
      builder('c', `${SCOPED_D}, ${CAPTOR}`, 'useContainer: k, '),
      run,
    ));
  });

  it('closed parent, the child has its own singleton D', async () => {
    await refused(lines(
      builder('k', `${TRANSIENT_D}, ${TRANSIENT_T}`, closedOn('T')),
      builder('c', `${SINGLE_D}, ${CAPTOR}`, 'useContainer: k, '),
      run,
    ));
  });

  // The T of a nested partial of the child is not dropped because the parent lists a partial that registers the same token.
  it('own T in a nested partial that captures is refused, the parent has T in a listed partial', async () => {
    await refused(lines(
      'class Mine { constructor(readonly d: D) {} }',
      partial('low', `${TRANSIENT_D}, ${TRANSIENT_T}`),
      partial('inner', "{ token: T, provider: Mine, lifecycle: 'transient', scoped: true }", 'expects: [D], '),
      partial('outer', '', 'extends: [inner], '),
      builder('k', '', 'extends: [low], '),
      builder('c', CAPTOR, 'useContainer: k, extends: [outer], '),
      run,
    ));
  });

  // `extends` names the partial as the import renames it: its T is still the one the child builds.
  it('own T in a listed partial an import renames is judged, the parent has its own T', async () => {
    const shared = lines(
      'class Mine { constructor(readonly d: D) {} }',
      partial('low', "{ token: T, provider: Mine, lifecycle: 'transient', scoped: true }", 'expects: [D], '),
      'export { D, S, T, low };',
    );
    const source = [
      "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
      "import { D, S, T, low as other } from './t00-shared';",
      builder('k', `${TRANSIENT_D}, ${TRANSIENT_T}`),
      builder('c', CAPTOR, 'useContainer: k, extends: [other], '),
      run,
    ].join('\n');
    expect(check(source, { [SHARED]: shared })).toEqual(capture(source));
    await expect(bundleApp({ 'app.ts': source, 't00-shared.ts': shared })).rejects.toThrow(MESSAGE);
  });

  it('own T in a listed partial an import renames is judged, the parent has its T in a nested partial', async () => {
    const shared = lines(
      'class Mine { constructor(readonly d: D) {} }',
      partial('low', "{ token: T, provider: Mine, lifecycle: 'transient', scoped: true }", 'expects: [D], '),
      'export { D, S, T, low };',
    );
    const source = [
      "import { defineBuilderConfig, definePartialConfig } from '@djodjonx/neosyringe';",
      "import { D, S, T, low as other } from './t00-shared';",
      partial('pin', TRANSIENT_T, 'expects: [D], '),
      partial('pout', '', 'extends: [pin], '),
      builder('k', TRANSIENT_D, 'extends: [pout], '),
      builder('c', CAPTOR, 'useContainer: k, extends: [other], '),
      run,
    ].join('\n');
    expect(check(source, { [SHARED]: shared })).toEqual(capture(source));
    await expect(bundleApp({ 'app.ts': source, 't00-shared.ts': shared })).rejects.toThrow(MESSAGE);
  });

  // The T of a nested partial replaces the one the parent has in place of its old container's.
  it('own T in a nested partial that captures is refused, the parent takes T from an old container', async () => {
    await refused(lines(
      "import { declareContainerTokens } from '@djodjonx/neosyringe';",
      'class Mine { constructor(readonly d: D) {} }',
      'const old = { resolve: (): unknown => undefined };',
      'const legacy = declareContainerTokens<{ T: T }>(old);',
      partial('inner', "{ token: T, provider: Mine, lifecycle: 'transient', scoped: true }", 'expects: [D], '),
      partial('outer', '', 'extends: [inner], '),
      builder('k', `${TRANSIENT_D}, { token: T, lifecycle: 'transient', scoped: true }`, 'useContainer: legacy, '),
      builder('c', CAPTOR, 'useContainer: k, extends: [outer], '),
      run,
    ));
  });

  it('own T in a nested partial that captures is refused, the container takes T from its old container', async () => {
    await refused(lines(
      "import { declareContainerTokens } from '@djodjonx/neosyringe';",
      'class Mine { constructor(readonly d: D) {} }',
      'const old = { resolve: (): unknown => undefined };',
      'const legacy = declareContainerTokens<{ T: T }>(old);',
      partial('inner', "{ token: T, provider: Mine, lifecycle: 'transient', scoped: true }", 'expects: [D], '),
      partial('outer', '', 'extends: [inner], '),
      builder('c', `${TRANSIENT_D}, ${CAPTOR}`, 'useContainer: legacy, extends: [outer], '),
      run,
    ));
  });

  // The T of a nested partial replaces the value the parent's scopes are given.
  it('own T in a nested partial that captures is refused, the parent takes it as a scope input', async () => {
    const program = lines(
      "import { useInterface } from '@djodjonx/neosyringe';",
      'interface Input { d?: D }',
      'const input = useInterface<Input>();',
      'class Mine { constructor(readonly d: D) {} }',
      partial('inner', "{ token: input, provider: Mine, lifecycle: 'transient', scoped: true }", 'expects: [D], '),
      partial('outer', '', 'extends: [inner], '),
      builder('k', '', 'scopeInputs: [input], '),
      builder('c', `${TRANSIENT_D}, ${CAPTOR}`, 'useContainer: k, extends: [outer], '),
      run,
    );
    // Here `S` takes the input.
    await refused(program.replace('class S { constructor(readonly t: T) {} }', 'class S { constructor(readonly t: Input) {} }'), ['S', 'Input', 'D']);
  });

  it('factory transient of the parent', async () => {
    await refused(lines(
      builder('k', `${TRANSIENT_D}, { token: T, useFactory: true, provider: (r) => new T(r.resolve(D)), dependencies: [D], lifecycle: 'transient' }`),
      builder('c', `${SCOPED_D}, ${CAPTOR}`, 'useContainer: k, '),
      run,
    ));
  });
});

describe('a transient of a parent that is given no disposable transient', () => {
  const SAME_D = 'c.resolve(S).t.d === k.resolve(D)';

  it('parent singleton D, S in the child', async () => {
    await accepted(lines(
      builder('k', `${SINGLE_D}, ${TRANSIENT_T}`),
      builder('c', `${SCOPED_TRANSIENT_D}, { token: S }`, 'useContainer: k, '),
      runClosed(SAME_D, 'c', 'k'),
    ), true);
  });

  it('parent singleton D, S in a listed partial', async () => {
    await accepted(lines(
      partial('p', '{ token: S }', 'expects: [T], '),
      builder('k', `${SINGLE_D}, ${TRANSIENT_T}`),
      builder('c', SCOPED_TRANSIENT_D, 'useContainer: k, extends: [p], '),
      runClosed(SAME_D, 'c', 'k'),
    ), true);
  });

  it('grandparent singleton D replaced by a transient', async () => {
    await accepted(lines(
      builder('g', `${SINGLE_D}, ${TRANSIENT_T}`),
      builder('k', SCOPED_TRANSIENT_D, 'useContainer: g, '),
      builder('c', '{ token: S }', 'useContainer: k, '),
      runClosed('c.resolve(S).t.d === g.resolve(D)', 'c', 'k', 'g'),
    ), true);
  });

  it('closed parent, the child has its own transient D', async () => {
    await accepted(lines(
      builder('k', `${SINGLE_D}, ${TRANSIENT_T}`, closedOn('T')),
      builder('c', `${TRANSIENT_D}, { token: S }`, 'useContainer: k, '),
      runClosed('c.resolve(S).t.d.d', 'c', 'k'),
    ), 'd');
  });

  // The child builds the T its nested partial replaces: the parent's, which takes its disposable D, never reaches S.
  it('own T in a nested partial that does not capture is accepted', async () => {
    await accepted(lines(
      'class Mine { readonly d = undefined as unknown as D; }',
      partial('inner', "{ token: T, provider: Mine, lifecycle: 'transient', scoped: true }"),
      partial('outer', '', 'extends: [inner], '),
      builder('k', `${TRANSIENT_D}, ${TRANSIENT_T}`),
      builder('c', '{ token: S }', 'useContainer: k, extends: [outer], '),
      runClosed('c.resolve(S).t.d ?? null', 'c', 'k'),
    ), null);
  });
});
