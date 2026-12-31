/**
 * #659, #661 (MG-71): the capture check finds a listed partial and a parent by identity, not by their variable name. Each
 * program has several files: it is checked, then built from the same files, and an accepted one is run. A decoy is a file
 * the program does not import, first in program order, with another config under the name the container writes.
 * Needs `pnpm build`.
 */
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { closeView, openProgramView, projectOf } from './helpers/program-view';
import { bundleApp, runBundle } from './helpers/t21-bundle';

// The built analyzer, as the built plugin reads it.
const { Analyzer } = await import('../../packages/core/dist/analyzer/index.mjs' as string) as typeof import('@djodjonx/neosyringe-core/analyzer');

/** Where the check reads the virtual files of a program: beside the tsconfig it takes its options from. */
const DIR = path.join(process.cwd(), 'tests/e2e/fixtures');
const TSCONFIG = path.join(DIR, 'tsconfig.harness.json');

type Files = Record<string, string>;

/** Marks where the error must sit: it is written right before it. */
const AT = '/*!*/';

const CLASSES = `export class D { static open = 0; d = 'd'; constructor() { D.open += 1; } dispose() { D.open -= 1; } }
export class S { constructor(readonly d: D) {} }
export class T { constructor(readonly d: D) {} }
export class U { constructor(readonly t: T) {} }
`;

const file = (...written: string[]): string =>
  `import { declareContainerTokens, defineBuilderConfig, definePartialConfig } from '@djodjonx/neosyringe';
import { D, S, T, U } from './d';
${written.join('\n')}\n`;

/** The files of a program. `decoy` comes first, in the check as in the build, which reads its roots sorted by name. */
const program = (files: Files, decoy?: string): Files =>
  ({ ...(decoy === undefined ? {} : { '0-decoy.ts': file(decoy) }), 'd.ts': CLASSES, ...files });

const partial = (name: string, registrations: string, more = ''): string =>
  `const ${name} = definePartialConfig({ ${more}injections: [${registrations}] });`;
const builder = (name: string, registrations: string, more = '', label = name): string =>
  `const ${name} = defineBuilderConfig({ name: '${label}', ${more}injections: [${registrations}] });`;
const run = 'export function run() { return 1; }';
/** Reads `expression`, destroys the containers, and answers what was read with the number of `D` left open. */
const runClosed = (expression: string, ...containers: string[]): string =>
  `export async function run() { const read = ${expression}; ${containers.map((name) => `await ${name}.destroy(); `).join('')}`
  + 'return [read, D.open]; }';
const READ = 'c.resolve(S).d.d';

const TRANSIENT = "{ token: D, lifecycle: 'transient' }";
const SINGLETON = '{ token: D }';
const CAPTOR = `${AT}{ token: S }`;

function check(files: Files) {
  const view = openProgramView({
    files: Object.fromEntries(Object.entries(files).map(([name, text]) => [path.join(DIR, name), text])),
    options: projectOf(TSCONFIG).options,
  });
  try {
    return new Analyzer(view, { root: process.cwd(), validation: 'strict' }).extractAllErrors().map((error) => ({
      file: path.basename(error.origin.file),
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

/** The file and the place of the one mark of a program. */
function mark(files: Files): { file: string; line: number; column: number } {
  const found = Object.entries(files).flatMap(([name, source]) => source.split('\n').flatMap((text, index) => {
    const at = text.indexOf(AT);
    return at === -1 ? [] : [{ file: name, line: index + 1, column: at + AT.length + 1 }];
  }));
  expect(found).toHaveLength(1);
  return found[0]!;
}

/** The check gives one capture of `D`, at the mark, and the build stops on it, at the same place with the same text. */
async function refused(files: Files, chain = ['S', 'D']): Promise<void> {
  const place = mark(files);
  const message = `NEO_DISPOSABLE_TRANSIENT_CAPTURED: container 'c' singleton '${chain[0]}' captures disposable transient 'D'. `
    + 'A transient is owned by the caller and is never closed by the container. Register it as a singleton, or construct it '
    + "inside the singleton and close it from that service's own dispose.";
  expect(check(files)).toEqual([{ ...place, code: 'NEO_DISPOSABLE_TRANSIENT_CAPTURED', message, chain }]);
  const diagnostic = await bundleApp(files).then(() => 'built', (error: unknown) => String(error));
  expect(diagnostic).toContain(`${place.file}:${place.line}:${place.column} error NEO_DISPOSABLE_TRANSIENT_CAPTURED`);
  expect(diagnostic).toContain(message);
}

/** The check gives nothing, and the built program runs, answers `value` and closes every `D` it built. */
async function accepted(files: Files, value = 'd'): Promise<void> {
  expect(check(files)).toEqual([]);
  expect(await runBundle((await bundleApp(files)).code)).toEqual([value, 0]);
}

/** `c` lists, as `r`, the partial `a` of `a.ts`. */
const listing = (from: string, ...rest: string[]): string => file(`import ${from};`, ...rest);
const RENAMED = "{ a as r } from './a'";
const capturing = builder('c', CAPTOR, 'extends: [r], ');

describe('a transient of a listed partial that an import renames', () => {
  const a = file(`export ${partial('a', TRANSIENT)}`);

  it('renamed import', async () => {
    await refused(program({ 'a.ts': a, 'app.ts': listing(RENAMED, capturing, run) }));
  });

  it('default import', async () => {
    await refused(program({
      'a.ts': file(partial('a', TRANSIENT), 'export default a;'),
      'app.ts': listing("r from './a'", capturing, run),
    }));
  });

  it('renamed by a barrel', async () => {
    await refused(program({
      'a.ts': a,
      'barrel.ts': "export { a as r } from './a';\n",
      'app.ts': listing("{ r } from './barrel'", capturing, run),
    }));
  });

  it('captor in the renamed partial', async () => {
    await refused(program({
      'a.ts': file(`export ${partial('a', CAPTOR, 'expects: [D], ')}`),
      'app.ts': listing(RENAMED, builder('c', TRANSIENT, 'extends: [r], '), run),
    }));
  });

  it('through a plain transient', async () => {
    await refused(program({
      'a.ts': file(`export ${partial('a', `${TRANSIENT}, { token: T, lifecycle: 'transient' }`)}`),
      'app.ts': listing(RENAMED, builder('c', `${AT}{ token: U }`, 'extends: [r], '), run),
    }), ['U', 'T', 'D']);
  });

  it('listed by the parent', async () => {
    await refused(program({
      'a.ts': a,
      'app.ts': listing(RENAMED, builder('k', '', 'extends: [r], '), builder('c', CAPTOR, 'useContainer: k, '), run),
    }));
  });

  it('listed by a closed parent', async () => {
    await refused(program({
      'a.ts': a,
      'app.ts': listing(
        RENAMED,
        builder('k', '', "optimization: { mode: 'closed', roots: [D] }, extends: [r], "),
        builder('c', CAPTOR, 'useContainer: k, '),
        run,
      ),
    }));
  });
});

describe('a transient of a parent that an import names otherwise', () => {
  const under = (from: string, parent: string): string => listing(from, builder('c', CAPTOR, `useContainer: ${parent}, `), run);
  const k = file(`export ${builder('k', TRANSIENT)}`);

  it('renamed parent', async () => {
    await refused(program({ 'k.ts': k, 'app.ts': under("{ k as q } from './k'", 'q') }));
  });

  it('parent as a default import', async () => {
    await refused(program({
      'k.ts': file(builder('k', TRANSIENT), 'export default k;'),
      'app.ts': under("q from './k'", 'q'),
    }));
  });

  it('same variable name as the parent', async () => {
    await refused(program({
      'k.ts': file(`export ${builder('c', TRANSIENT, '', 'k')}`),
      'app.ts': under("{ c as k } from './k'", 'k'),
    }));
  });
});

describe('a renamed import that holds a singleton, beside a decoy of the name it is given', () => {
  it('renamed partial with a singleton', async () => {
    await accepted(program({
      'a.ts': file(`export ${partial('a', SINGLETON)}`),
      'app.ts': listing(RENAMED, builder('c', CAPTOR, 'extends: [r], '), runClosed(READ, 'c')),
    }, `export ${partial('r', TRANSIENT)}`));
  });

  it('renamed parent with a singleton', async () => {
    await accepted(program({
      'k.ts': file(`export ${builder('k', SINGLETON)}`),
      'app.ts': listing("{ k as q } from './k'", builder('c', CAPTOR, 'useContainer: q, '), runClosed(READ, 'c', 'q')),
    }, `export ${builder('q', TRANSIENT)}`));
  });
});

/** The listed config holds one of `D`, the decoy of the same name holds the other. */
function twin(listed: string, other: string, write: (registrations: string) => string, app: string): Files {
  return program({ 'a.ts': file(`export ${write(listed)}`), 'app.ts': app }, `export ${write(other)}`);
}

describe('a listed partial and another partial of its name', () => {
  const write = (registrations: string) => partial('a', registrations);
  const app = (tail: string) => listing("{ a } from './a'", builder('c', CAPTOR, 'extends: [a], '), tail);

  it('same name, listed singleton', async () => {
    await accepted(twin(SINGLETON, TRANSIENT, write, app(runClosed(READ, 'c'))));
  });

  it('same name, listed transient', async () => {
    await refused(twin(TRANSIENT, SINGLETON, write, app(run)));
  });
});

describe('a partial the parent lists and another partial of its name', () => {
  const write = (registrations: string) => partial('a', registrations);
  const app = (tail: string) =>
    listing("{ a } from './a'", builder('k', '', 'extends: [a], '), builder('c', CAPTOR, 'useContainer: k, '), tail);

  it('parent partial, listed singleton', async () => {
    await accepted(twin(SINGLETON, TRANSIENT, write, app(runClosed(READ, 'c', 'k'))));
  });

  it('parent partial, listed transient', async () => {
    await refused(twin(TRANSIENT, SINGLETON, write, app(run)));
  });
});

describe('a parent and another container of its name', () => {
  const write = (registrations: string) => builder('k', registrations);
  const app = (tail: string) => listing("{ k } from './a'", builder('c', CAPTOR, 'useContainer: k, '), tail);

  it('two parents k, listed singleton', async () => {
    await accepted(twin(SINGLETON, TRANSIENT, write, app(runClosed(READ, 'c', 'k'))));
  });

  it('two parents k, listed transient', async () => {
    await refused(twin(TRANSIENT, SINGLETON, write, app(run)));
  });
});

describe('a config that only shares the name written in `useContainer`', () => {
  it('partial named as the parent', async () => {
    await accepted(program({
      'app.ts': file(builder('k', SINGLETON), builder('c', CAPTOR, 'useContainer: k, '), runClosed(READ, 'c', 'k')),
    }, `export ${partial('k', TRANSIENT)}`));
  });

  it('container named as the old one', async () => {
    await accepted(program({
      'app.ts': file(
        "const old = declareContainerTokens<{ D: D }>({ resolve: (): unknown => ({ d: 'old' }) });",
        builder('c', CAPTOR, 'useContainer: old, '),
        runClosed(READ, 'c'),
      ),
    }, `export ${builder('old', TRANSIENT)}`), 'old');
  });
});
