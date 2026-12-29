import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as ts from 'typescript';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Analyzer } from '../../src/analyzer/Analyzer';
import { planFileTransform, type FilePlan } from '../../src/app/planFileTransform';
import { createClassicBinding } from '../../src/bindings/typescript-classic';
import { createNativeBinding, type NativeBinding, type NativeProgram } from '../../src/bindings/typescript-native';
import type { ProgramView } from '../../src/compiler';
import {
  containerFile,
  didYouMean,
  NO_SUCH_NAME,
  noExportedMember,
  noSuchModule,
  removeProjects,
  unresolvedAt,
  unresolvedNameAt,
  writeProject,
} from '../helpers/unresolvedProject';

// Acceptance line -> test: A2 no module, A3 shapes, A4 registration, A5 bindings, A9 not refused, A13 requests.
// A `useInterface<T>()` or `useProperty` call over an import that names no module or no export is refused at the import.

const TIMEOUT = 120_000;

let native: NativeBinding;
let sync: typeof import('typescript-native/sync');
beforeAll(async () => {
  const [syncModule, astModule, is, fs] = await Promise.all([
    import('typescript-native/sync'),
    import('typescript-native/ast'),
    import('typescript-native/ast/is'),
    import('typescript-native/fs'),
  ]);
  const { version } = createRequire(import.meta.url)('typescript-native/package.json') as { version: string };
  sync = syncModule;
  native = createNativeBinding({ sync, ast: astModule, is, fs, version });
});
afterAll(() => native.close());

const opened: ProgramView[] = [];
afterEach(() => {
  for (const view of opened.splice(0)) view.close();
  removeProjects();
});

/** The messages of the whole project, on both bindings, sorted: the order of the files is the program's. */
function expectOnBoth(root: string, expected: readonly string[]): void {
  for (const binding of [createClassicBinding(ts), native]) {
    const view = binding.openView(binding.resolveProject({ cwd: root }));
    opened.push(view);
    const found = new Analyzer(view, { root, validation: 'strict' }).extractAllErrors().map((error) => error.message).sort();
    expect(found, binding === native ? 'native' : 'classic').toEqual([...expected].sort());
  }
}

const USE = "import { useInterface, useProperty } from '@djodjonx/neosyringe';";
const K = 'export interface ILog {}\nexport class Cls { constructor(public name?: string, public other?: string) {} }\n';

/** A file of token calls: its imports, then its statements. */
const source = (...lines: readonly string[]): string => [USE, ...lines, ''].join('\n');

/** The message of the name `refused`, at its first place in `text`, written at `src/<file>.ts`. */
const named = (file: string, text: string, refused: string, reason: string): string =>
  unresolvedNameAt(`src/${file}.ts`, text, refused, text.indexOf(refused), reason);

/** The files of `src/`, by their name. */
const sources = (files: Record<string, string>): Record<string, string> =>
  Object.fromEntries(Object.entries(files).map(([name, text]) => [`src/${name}.ts`, text]));

/** A healthy project of `n` files of token calls, none of which holds a container. */
function tokenFiles(n: number): string {
  const files: Record<string, string> = {};
  for (let index = 0; index < n; index += 1) {
    files[`i${index}`] = `export interface I${index} {}\n`;
    files[`c${index}`] = `export class C${index} {}\n`;
    files[`t${index}`] = source(
      `import type { I${index} } from './i${index}.js';`,
      `import { C${index} } from './c${index}.js';`,
      `export const T = useInterface<I${index}>();`,
      `export const P = useProperty(C${index}, 'name');`,
    );
  }
  return writeProject(sources(files));
}

/** What is measured: it reads the program of `view` as the check does, or as a build does. */
type Run = (view: ProgramView) => void;

/** The requests to the native compiler of `run` on the program of `root`, by method. */
function requestsOf(root: string, readsImports: boolean, run: Run): Record<string, number> {
  const api = new sync.API({ cwd: root });
  const snapshot = api.createSnapshot({ openProjects: [`${root}/tsconfig.json`] });
  const client = (api as unknown as { client: { apiRequest: (method: string, params: unknown) => unknown } }).client;
  const apiRequest = client.apiRequest;
  const requests: Record<string, number> = {};
  client.apiRequest = (method, params) => {
    requests[method] = (requests[method] ?? 0) + 1;
    return apiRequest.call(client, method, params);
  };
  try {
    const view = native.viewOf(snapshot.getProjects()[0]!.program as unknown as NativeProgram);
    opened.push(view);
    // Without `compilerFailure` the analysis reads no import: the difference is what reading them costs.
    run(readsImports ? view : { ...view, compilerFailure: undefined });
    return requests;
  } finally {
    client.apiRequest = apiRequest;
    snapshot.dispose();
    api.close();
  }
}

/** The check: the errors of every file of a healthy project. */
const checked = (root: string): Run => (view) => {
  expect(new Analyzer(view, { root, validation: 'strict' }).extractAllErrors()).toEqual([]);
};

/** The plan of `src/<name>.ts`, as a build asks for it. */
function planOf(view: ProgramView, root: string, name: string): FilePlan {
  return planFileTransform({
    view,
    file: `${root}/src/${name}.ts`,
    context: { root, validation: 'strict' },
    options: {
      debugHelpers: false,
      testOverrides: false,
      tsconfig: `${root}/tsconfig.json`,
      dependenciesOf: () => [],
      state: { registeredTokens: new Set(), usedTokens: new Map(), generatedContainerVars: new Set() },
    },
  });
}

/** The build: the plan of each of the `n` files of token calls of a healthy project. */
const built = (root: string, n: number): Run => (view) => {
  for (let index = 0; index < n; index += 1) {
    expect(planOf(view, root, `t${index}`)).toMatchObject({ kind: 'transform', diagnostics: [] });
  }
};

/**
 * What reading the imports adds to the requests of `run` on a healthy project of `n` files of token calls. A request its batch
 * saves is not added: without it, a build asks the types of the names of each file in turn.
 */
function addedRequests(n: number, run: (root: string, n: number) => Run): Record<string, number> {
  const root = tokenFiles(n);
  const without = requestsOf(root, false, run(root, n));
  return Object.fromEntries(
    Object.entries(requestsOf(root, true, run(root, n)))
      .map(([method, count]) => [method, count - (without[method] ?? 0)] as const)
      .filter(([, count]) => count > 0),
  );
}

describe('a token call over a broken import', () => {
  it('no module', () => {
    const app = source("import type { ILog } from './kk.js';", 'export const T = useInterface<ILog>();');
    const root = writeProject(sources({ app }));

    expectOnBoth(root, [unresolvedAt('src/app.ts', app, './kk.js', noSuchModule('./kk.js'))]);
  }, TIMEOUT);

  it('shapes', () => {
    const imported = "import type { ILogg } from './k.js';";
    const holder = containerFile([imported], [], 'Holder') + 'export const T = useInterface<ILogg>();\n';
    const barrel = "export { ILogg } from './k.js';\n";
    const files = {
      holder,
      held: source(imported, 'declare const app: { resolve(token: unknown): unknown };', 'const T = useInterface<ILogg>();', 'app.resolve(T);'),
      property: source("import { Clss } from './k.js';", "export const P = useProperty(Clss, 'name');"),
      byDefault: source("import Logg from './k.js';", 'export const T = useInterface<Logg>();'),
      barrel,
      viaBarrel: source("import type { ILogg } from './barrel.js';", 'export const T = useInterface<ILogg>();'),
      renamed: source("import type { ILogg as L } from './k.js';", 'export const T = useInterface<L>();'),
      alias: source(imported, 'type M = ILogg;', 'export const T = useInterface<M>();'),
      boxed: source(imported, 'class Box<T> { value?: T; }', 'export const T = useInterface<Box<ILogg>>();'),
      namespace: source("import type * as K from './k.js';", 'export const T = useInterface<K.ILogg>();'),
      inline: source("export const T = useInterface<import('./k.js').ILogg>();"),
    };
    const root = writeProject(sources({ k: K, ...files }));
    const near = (file: keyof typeof files, module: string, name = 'ILogg', close = 'ILog'): string =>
      named(file, files[file], name, didYouMean(module, name, close));

    expectOnBoth(root, [
      near('holder', './k.js'),
      near('held', './k.js'),
      near('property', './k.js', 'Clss', 'Cls'),
      named('byDefault', files.byDefault, 'Logg', `Module '"${root}/src/k"' has no default export.`),
      near('barrel', './k.js'),
      near('renamed', './k.js'),
      near('alias', './k.js'),
      near('boxed', './k.js'),
      // The written name is the one after the namespace.
      unresolvedNameAt('src/namespace.ts', files.namespace, 'ILogg', files.namespace.indexOf('ILogg'), didYouMean(`${root}/src/k`, 'ILogg', 'ILog')),
      named('inline', files.inline, 'ILogg', `Namespace '"${root}/src/k"' has no exported member 'ILogg'.`),
    ]);
  }, TIMEOUT);

  it('registration', () => {
    const direct = containerFile(
      ["import type { ILogg } from './k.js';", 'class Impl {}'],
      ['{ token: useInterface<ILogg>(), provider: Impl }'],
      'Direct',
    );
    const held = containerFile(
      ["import type { Zzz } from './k.js';", 'class Impl {}', 'const LOG = useInterface<Zzz>();'],
      ['{ token: LOG, provider: Impl }'],
      'Held',
    );
    const property = [
      "import { useProperty } from '@djodjonx/neosyringe';",
      containerFile(
        ["import { Clss } from './k.js';"],
        ["{ token: useProperty(Clss, 'name'), provider: () => 'x', useFactory: true, dependencies: [] }"],
        'Property',
      ),
    ].join('\n');
    const root = writeProject(sources({ k: K, direct, held, property }));

    expectOnBoth(root, [
      named('direct', direct, 'ILogg', didYouMean('./k.js', 'ILogg', 'ILog')),
      named('held', held, 'Zzz', noExportedMember('./k.js', 'Zzz')),
      named('property', property, 'Clss', didYouMean('./k.js', 'Clss', 'Cls')),
    ]);
  }, TIMEOUT);

  it('bindings', () => {
    // No compiler diagnostic at the names: the sentence is our own.
    const app = source(
      '// @ts-ignore',
      "import type { ILogg } from './k.js';",
      "import type * as K from './k.js';",
      'export const T = useInterface<ILogg>();',
      '// @ts-ignore',
      'export const U = useInterface<K.Zzz>();',
    );
    const root = writeProject(sources({ k: K, app }));

    expectOnBoth(root, [named('app', app, 'ILogg', NO_SUCH_NAME), named('app', app, 'Zzz', NO_SUCH_NAME)]);
  }, TIMEOUT);

  it('not refused', () => {
    const tsconfig = JSON.stringify({
      compilerOptions: {
        target: 'ES2022', module: 'nodenext', moduleResolution: 'nodenext', strict: true, types: [], noEmit: true, skipLibCheck: true,
        paths: { '@lib/*': ['./src/lib/*'] },
      },
      include: ['src'],
    });
    const right = source(
      "import type { ILog } from './barrel.js';",
      "import type { ILog as Starred } from './star.js';",
      "import type { IAliased } from '@lib/aliased.js';",
      "import type { ITyped } from './typed.js';",
      "import { Unused } from './nowhere.js';",
      "import type { Gone } from './gone.js';",
      "import type { Broken } from './k.js';",
      "import { Cls } from './k.js';",
      'interface IHolder { other: Gone }',
      'export const tokens = [useInterface<ILog>(), useInterface<Starred>(), useInterface<IAliased>(), useInterface<ITyped>()];',
      'export const held = useInterface<IHolder>();',
      "export const P = useProperty<Broken>(Cls, 'name');",
    );
    const registered = [
      "import { useProperty } from '@djodjonx/neosyringe';",
      containerFile(
        ["import type { Broken } from './k.js';", "import { Cls } from './k.js';"],
        ["{ token: useProperty<Broken>(Cls, 'other'), provider: () => 'x', useFactory: true, dependencies: [] }"],
      ),
    ].join('\n');
    const refused = source("import type { Zzz } from './k.js';", 'export const T = useInterface<Zzz>();');
    const root = writeProject({
      'tsconfig.json': tsconfig,
      'src/typed.d.ts': 'export interface ITyped {}\n',
      ...sources({
        k: K,
        right,
        registered,
        refused,
        barrel: "export { ILog } from './k.js';\n",
        star: "export * from './k.js';\n",
        'lib/aliased': 'export interface IAliased {}\n',
      }),
    });

    expectOnBoth(root, [named('refused', refused, 'Zzz', noExportedMember('./k.js', 'Zzz'))]);
  }, TIMEOUT);

  it('requests', () => {
    const app = source("import type { Zzz } from './k.js';", 'export const T = useInterface<Zzz>();');
    const root = writeProject(sources({ k: K, app }));
    const refusal = named('app', app, 'Zzz', noExportedMember('./k.js', 'Zzz'));
    expectOnBoth(root, [refusal]);
    const view = native.openView(native.resolveProject({ cwd: root }));
    opened.push(view);
    expect(planOf(view, root, 'app')).toMatchObject({ kind: 'transform', diagnostics: [{ message: refusal }] });

    // One request names the imports of the whole program, one types the names the token calls of all its files write.
    for (const run of [checked, built]) {
      const one = addedRequests(1, run);
      expect(addedRequests(20, run), run.name).toEqual(one);
      expect(Object.values(one).reduce((total, count) => total + count, 0), run.name).toBeLessThanOrEqual(4);
    }
  }, TIMEOUT);
});

describe('a registration that writes a name that is only a type', () => {
  it('A1 a declared or imported type keeps its message', () => {
    const app = [
      "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';",
      "import { INamed } from './i.js';",
      "import type { ITyped } from './i.js';",
      'interface ILog {}',
      'class Impl implements ILog {}',
      'const settings = {};',
      "export const a = defineBuilderConfig({ name: 'A', injections: [{ token: ILog }] });",
      "export const b = defineBuilderConfig({ name: 'B', injections: [{ token: INamed }] });",
      "export const c = defineBuilderConfig({ name: 'C', injections: [{ token: ITyped, provider: Impl }] });",
      "export const d = defineBuilderConfig({ name: 'D', injections: [{ token: useInterface<ILog>(), provider: ILog }] });",
      "export const e = defineBuilderConfig({ name: 'E', injections: [{ token: useInterface<settings>() }] });",
      "export const f = defineBuilderConfig({ name: 'F', injections: [{ token: Nope }] });",
      '',
    ].join('\n');
    const root = writeProject({ 'src/i.ts': 'export interface INamed {}\nexport interface ITyped {}\n', 'src/app.ts': app });
    const anonymous = 'NEO_TOKEN_UNSUPPORTED: anonymous-object';

    expectOnBoth(root, [
      anonymous,
      anonymous,
      anonymous,
      'NEO_CONFIG_UNSUPPORTED: provider must be a class name or a namespace member; this expression is not read.',
      'NEO_TOKEN_UNSUPPORTED: any',
      // A name that nothing declares still says so, on both.
      unresolvedNameAt('src/app.ts', app, 'Nope', app.indexOf('Nope'), 'The name is not declared or imported here.'),
    ]);
  }, TIMEOUT);
});

describe('the errors page', () => {
  it('A7 errors page', () => {
    const app = source("import type { Zzz } from './k.js';", 'export const T = useInterface<Zzz>();');
    const root = writeProject(sources({ k: K, app }));
    const view = createClassicBinding(ts).openView(createClassicBinding(ts).resolveProject({ cwd: root }));
    opened.push(view);
    const [error] = new Analyzer(view, { root, validation: 'strict' }).extractAllErrors();
    const page = readFileSync(new URL('../../../../docs/api/errors.md', import.meta.url), 'utf8');
    const start = page.indexOf('\n## NEO_TOKEN_UNSUPPORTED');
    const entry = page.slice(start, page.indexOf('\n## ', start + 1));

    // The message as it is printed for a missing name, its place and its name replaced by the placeholders.
    const printed = error!.message.replace('"Zzz"', '"<name>"').replace('src/app.ts:2:15', '<file>:<line>:<column>');
    const line = `${printed.slice(0, printed.indexOf('<column>.') + '<column>.'.length)} <reason of the compiler>`;
    // The paragraph on token calls with its block: the block of another reason prints the same start of the line.
    expect(entry).toContain(`over such an import or over a name its module does not export:\n\n\`\`\`text\n${line}\n\`\`\``);
  }, TIMEOUT);
});
