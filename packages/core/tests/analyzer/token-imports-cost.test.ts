import { mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import * as ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import { planFileTransform } from '../../src/app/planFileTransform';
import { diskFiles } from '../../src/app/diskFiles';
import { createClassicBinding } from '../../src/bindings/typescript-classic';
import type { CompilerSession, ProgramView } from '../../src/compiler';
import {
  containerFile,
  noExportedMember,
  noSuchModule,
  removeProjects,
  unresolvedAt,
  unresolvedNameAt,
  writeProject,
} from '../helpers/unresolvedProject';

// What reading the imports of the token calls costs a dev rebuild, in calls on the view, and what it must still see (#597).
// Each call is counted on the files of the nodes it is given. A clock says nothing here.

const TIMEOUT = 120_000;
const binding = createClassicBinding(ts);
const USE = "import { useInterface } from '@djodjonx/neosyringe';";

const sessions: CompilerSession[] = [];
afterEach(() => {
  for (const session of sessions.splice(0)) session.close();
  removeProjects();
});

/** The calls on `view.syntax` and `view.semantics`: all of them, and `<method>:<file>` for each file a call is given a node of. */
type Tally = Map<string, number>;

const add = (tally: Tally, key: string): void => {
  tally.set(key, (tally.get(key) ?? 0) + 1);
};

function fileOf(value: unknown): string | undefined {
  const node = value as { getSourceFile?: () => ts.SourceFile } | null | undefined;
  return typeof node?.getSourceFile === 'function' ? path.basename(node.getSourceFile().fileName).replace(/(\.d)?\.ts$/, '') : undefined;
}

function counting<P extends object>(port: P, tally: Tally): P {
  return new Proxy(port, {
    get(target, key) {
      const member: unknown = Reflect.get(target, key);
      if (typeof member !== 'function') return member;
      return (...args: unknown[]) => {
        add(tally, 'all');
        const files = new Set(args.flatMap((arg) => (Array.isArray(arg) ? arg : [arg])).map(fileOf));
        for (const file of files) if (file !== undefined) add(tally, `${String(key)}:${file}`);
        return Reflect.apply(member, target, args) as unknown;
      };
    },
  });
}

/** The view, counted. Without `compilerFailure` the analysis reads no import: the difference is what reading them costs. */
function counted(view: ProgramView, readsImports: boolean, tally: Tally): ProgramView {
  const syntax = counting(view.syntax, tally);
  const semantics = counting(view.semantics, tally);
  return new Proxy(view, {
    get(target, key) {
      if (key === 'syntax') return syntax;
      if (key === 'semantics') return semantics;
      if (key === 'compilerFailure' && !readsImports) return undefined;
      const member: unknown = Reflect.get(target, key);
      return typeof member === 'function' ? (member.bind(target) as unknown) : member;
    },
  });
}

/** What a project has besides its sources, by path from the root: packages, and the folders `node_modules` links to. */
interface Around {
  readonly files?: Record<string, string>;
  readonly links?: Record<string, string>;
  /** A session keeps the declaration files in a store of its host, as the plugin gives one, unless this says none. */
  readonly store?: boolean;
}

/** One project held open, and the transforms and the watcher events a dev server gives its session. */
function dev(files: Record<string, string>, readsImports: boolean, { files: outside = {}, links = {}, store = true }: Around = {}) {
  const sources = Object.entries(files).map(([name, text]) => [`src/${name}.ts`, text] as const);
  const root = writeProject({ ...Object.fromEntries(sources), ...outside });
  for (const [link, target] of Object.entries(links)) {
    mkdirSync(path.dirname(path.join(root, link)), { recursive: true });
    symlinkSync(path.join(root, target), path.join(root, link), 'junction');
  }
  const resolve = () => binding.resolveProject({ cwd: root });
  const session = binding.openSession(resolve(), diskFiles, store ? { declarations: new Map() } : {});
  sessions.push(session);
  /** A name is one of `src/`, a path with a folder is from the root. */
  const at = (name: string): string => (name.includes('/') ? `${root}/${name}` : `${root}/src/${name}.ts`);
  const tally: Tally = new Map();
  return {
    tally,
    /** The messages of the plan of `src/<name>.ts`, as the plugin asks for it. */
    transform(name: string): string[] {
      const file = at(name);
      session.update(file, readFileSync(file, 'utf8'));
      session.addRoot(file);
      session.revalidate(file);
      const plan = planFileTransform({
        view: counted(session.view({ entry: file }), readsImports, tally),
        file,
        context: { root, validation: 'strict' },
        options: {
          debugHelpers: false,
          testOverrides: false,
          tsconfig: `${root}/tsconfig.json`,
          dependenciesOf: () => [],
          state: { registeredTokens: new Set(), usedTokens: new Map(), generatedContainerVars: new Set() },
        },
      });
      expect(plan.kind, name).toBe('transform');
      return plan.kind === 'transform' ? plan.diagnostics.map((error) => error.message) : [];
    },
    edit(name: string, text: string): void {
      writeFileSync(at(name), text);
      session.forget(at(name));
      session.invalidateFiles([at(name)], 'update');
    },
    remove(name: string): void {
      rmSync(at(name));
      session.remove(at(name));
    },
    create(name: string, text: string): void {
      writeFileSync(at(name), text);
      session.invalidateEnvironment('create');
      session.setRoots(resolve().fileNames);
    },
  };
}

type Dev = ReturnType<typeof dev>;

/** What reading the imports adds to the calls of `after`, once `before` has run: the calls with it minus the calls without. */
function added(files: Record<string, string>, before: (project: Dev) => void, after: (project: Dev) => void, around: Around = {}): Record<string, number> {
  const [without, read] = [false, true].map((readsImports) => {
    const project = dev(files, readsImports, around);
    before(project);
    project.tally.clear();
    after(project);
    return project.tally;
  }) as [Tally, Tally];
  return Object.fromEntries(
    [...read].map(([key, count]) => [key, count - (without.get(key) ?? 0)] as const).filter(([, count]) => count > 0),
  );
}

/** The added calls over the nodes of some files. */
const over = (calls: Record<string, number>, ...files: readonly string[]): string[] =>
  Object.keys(calls).filter((key) => files.includes(key.split(':')[1] ?? ''));

/** A file of its own, with an import and a token call: no file of the tests edits it, and it imports none that is edited. */
const SIDE = {
  side: `${USE}\nimport type { IClock } from './clock.js';\nexport const C = useInterface<IClock>();\n`,
  clock: 'export interface IClock { now(): number }\n',
};
const OTHER = 'export const other = 1;\n';
const PORT = 'export interface ILog { log(): void }\n';

/** The consumer every break and repair test transforms. It reaches the side file and an ordinary module that is edited. */
const appFrom = (specifier: string): string =>
  [USE, `import type { ILog } from '${specifier}';`, "import './side.js';", "import './other.js';", 'export const T = useInterface<ILog>();', ''].join('\n');

/** After a healthy edit of `edited`, an ordinary module by default, reading the imports asks nothing of the side file again. */
function expectSideKept(files: Record<string, string>, around: Around = {}, edited: readonly [string, string] = ['other', OTHER]): void {
  const calls = added(
    files,
    (project) => expect(project.transform('app')).toEqual([]),
    (project) => {
      project.edit(edited[0], `${edited[1]}// edited\n`);
      expect(project.transform('app')).toEqual([]);
    },
    around,
  );
  expect(over(calls, 'side', 'clock')).toEqual([]);
}

/** In one session: healthy, broken by `breaks`, then healthy again after `repairs`. */
function expectBrokenThenRepaired(
  files: Record<string, string>,
  breaks: (project: Dev) => void,
  repairs: (project: Dev) => void,
  error: string,
  around: Around = {},
): void {
  const project = dev(files, true, around);
  expect(project.transform('app')).toEqual([]);
  project.edit('other', `${OTHER}// edited\n`);
  expect(project.transform('app')).toEqual([]);
  breaks(project);
  expect(project.transform('app')).toEqual([error]);
  repairs(project);
  expect(project.transform('app')).toEqual([]);
}

/** The error of the name `ILog` that the module of `specifier` does not export. */
const noName = (specifier: string): string =>
  unresolvedNameAt('src/app.ts', appFrom(specifier), 'ILog', appFrom(specifier).indexOf('ILog'), noExportedMember(specifier, 'ILog'));

/** `n` services, one container that imports them all, and one consumer for each service. */
function services(n: number): Record<string, string> {
  const all = [...Array(n).keys()];
  const files: Record<string, string> = {
    container: containerFile(
      all.map((i) => `import { type I${i}, S${i} } from './s${i}.js';`),
      all.map((i) => `{ token: useInterface<I${i}>(), provider: S${i} }`),
    ),
  };
  for (const i of all) {
    files[`s${i}`] = `export interface I${i} { run(): void }\nexport class S${i} implements I${i} { run(): void {} }\n`;
    files[`c${i}`] = [
      USE,
      `import type { I${i} } from './s${i}.js';`,
      "import { App } from './container.js';",
      'declare const resolve: (container: unknown, token: unknown) => unknown;',
      `export const v = resolve(App, useInterface<I${i}>());`,
      '',
    ].join('\n');
  }
  return files;
}

/** The calls reading the imports adds to the rebuild of every module that depends on one edited service. */
function addedByOneEdit(n: number): number {
  const files = services(n);
  const modules = ['container', ...Array.from({ length: n }, (_, i) => `c${i}`)];
  const build = (project: Dev): void => {
    for (const module of modules) expect(project.transform(module), module).toEqual([]);
  };
  const calls = added(files, build, (project) => {
    project.edit('s0', `${files.s0}// edited\n`);
    build(project);
  });
  return calls.all ?? 0;
}

describe('reading the imports of the token calls on a dev rebuild', () => {
  it('added calls grow with the project, not its square', () => {
    const small = addedByOneEdit(10);
    const large = addedByOneEdit(20);

    expect(large).toBeLessThanOrEqual(2 * small + 100);
  }, TIMEOUT);

  it('break and repair in an imported file', () => {
    const files = { app: appFrom('./port.js'), port: PORT, other: OTHER, ...SIDE };

    expectSideKept(files);
    expectBrokenThenRepaired(
      files,
      (project) => project.edit('port', 'export interface Gone {}\n'),
      (project) => project.edit('port', PORT),
      noName('./port.js'),
    );
  }, TIMEOUT);

  it.each(['mts', 'cts'])('break and repair in a linked package of .%s source', (extension) => {
    const entry = `libs/p/index.${extension}`;
    const around: Around = {
      files: {
        'libs/p/package.json': JSON.stringify({ name: 'p', version: '1.0.0', type: 'module', exports: `./index.${extension}` }),
        [entry]: PORT,
      },
      links: { 'node_modules/p': 'libs/p' },
    };
    const files = { app: appFrom('p'), other: OTHER, ...SIDE };

    // The package is source of the workspace: its importers are known, so its edit keeps the other files.
    expectSideKept(files, around, [entry, PORT]);
    expectBrokenThenRepaired(
      files,
      (project) => project.edit(entry, 'export interface Gone {}\n'),
      (project) => project.edit(entry, PORT),
      noName('p'),
      around,
    );
  }, TIMEOUT);

  it('break and repair in an installed declaration file, with no declaration store', () => {
    const entry = 'node_modules/q/index.d.ts';
    const around: Around = {
      files: {
        'node_modules/q/package.json': JSON.stringify({ name: 'q', version: '1.0.0', type: 'module', types: 'index.d.ts' }),
        [entry]: PORT,
      },
      store: false,
    };

    expectBrokenThenRepaired(
      { app: appFrom('q'), other: OTHER, ...SIDE },
      (project) => project.edit(entry, 'export interface Gone {}\n'),
      (project) => project.edit(entry, PORT),
      noName('q'),
      around,
    );
  }, TIMEOUT);

  it('break and repair behind a re-export', () => {
    const files = { app: appFrom('./barrel.js'), barrel: "export * from './port.js';\n", port: PORT, other: OTHER, ...SIDE };

    expectSideKept(files);
    expectBrokenThenRepaired(
      files,
      (project) => project.edit('port', 'export interface Gone {}\n'),
      (project) => project.edit('port', PORT),
      noName('./barrel.js'),
    );
  }, TIMEOUT);

  it('delete then create again', () => {
    const files = { app: appFrom('./port.js'), port: PORT, other: OTHER, ...SIDE };

    expectSideKept(files);
    expectBrokenThenRepaired(
      files,
      (project) => project.remove('port'),
      (project) => project.create('port', PORT),
      unresolvedAt('src/app.ts', files.app, './port.js', noSuchModule('./port.js')),
    );
  }, TIMEOUT);

  it('edit of an ambient module root', () => {
    const declared = (name: string): string => `declare module 'virtual:port' {\n  export interface ${name} { log(): void }\n}\n`;
    const files = { app: appFrom('virtual:port'), 'globals.d': declared('ILog'), other: OTHER, ...SIDE };

    expectSideKept(files);
    expectBrokenThenRepaired(
      files,
      (project) => project.edit('globals.d', declared('Gone')),
      (project) => project.edit('globals.d', declared('ILog')),
      noName('virtual:port'),
    );
  }, TIMEOUT);

  it('edit of a module augmentation', () => {
    const augments = (name: string): string => `export {};\ndeclare module './port.js' {\n  export interface ${name} { log(): void }\n}\n`;
    const files = { app: appFrom('./port.js'), port: 'export interface Base {}\n', augment: augments('ILog'), other: OTHER, ...SIDE };

    expectSideKept(files);
    expectBrokenThenRepaired(
      files,
      (project) => project.edit('augment', augments('Gone')),
      (project) => project.edit('augment', augments('ILog')),
      noName('./port.js'),
    );

    // The augmentation takes its member from a module the consumer does not reach by its imports.
    const shape = 'export interface Shape { log(): void }\n';
    const shaped = "import type { Shape } from './shape.js';\ndeclare module './port.js' {\n  export type ILog = Shape;\n}\n";
    expectBrokenThenRepaired(
      { ...files, augment: shaped, shape },
      (project) => project.edit('shape', 'export interface Gone {}\n'),
      (project) => project.edit('shape', shape),
      unresolvedNameAt('src/augment.ts', shaped, 'Shape', shaped.indexOf('Shape'), noExportedMember('./shape.js', 'Shape')),
    );
  }, TIMEOUT);

  it('a healthy edit asks only what changed', () => {
    const consumer = [
      USE,
      "import type { IService } from './service.js';",
      "import './side.js';",
      'export const T = useInterface<IService>();',
      '',
    ].join('\n');
    const service = `${USE}\nimport type { IDep } from './dep.js';\nexport interface IService extends IDep {}\nexport const D = useInterface<IDep>();\n`;
    const files = { first: consumer, second: consumer, service, dep: 'export interface IDep { dep(): void }\n', ...SIDE };
    const build = (project: Dev): void => {
      expect(project.transform('first')).toEqual([]);
      expect(project.transform('second')).toEqual([]);
    };

    const calls = added(files, build, (project) => {
      project.edit('service', `${service}// edited\n`);
      build(project);
    });

    // Nothing of a file whose imports did not change.
    expect(over(calls, 'side', 'clock', 'dep')).toEqual([]);
    // What changed is asked, once for the program, however many modules are transformed on it.
    expect({ symbols: calls['symbolsAt:service'], types: calls['typesAt:service'] }).toEqual({ symbols: 1, types: 1 });
  }, TIMEOUT);
});
