import { rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import * as ts from 'typescript';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Analyzer as ViewAnalyzer } from '../../src/analyzer/Analyzer';
import { Analyzer } from '../../src/analyzer/index';
import { createClassicBinding } from '../../src/bindings/typescript-classic';
import { createNativeBinding, type NativeBinding, type NativeProgram } from '../../src/bindings/typescript-native';
import { programOf, type ProgramView } from '../../src/compiler';
import {
  containerFile,
  LOGGER,
  needsExtension,
  NO_DIAGNOSTIC,
  noSuchModule,
  removeProjects,
  specifierSpan,
  unresolvedAt,
  writeProject,
} from '../helpers/unresolvedProject';

// Acceptance line -> test: A1 missing import, A2 two uses, A3 ts-ignore, A4 positions, A5 unneeded, A6 untyped, A7 asked,
// A8 other file. Every test runs on both bindings and compares the whole error list.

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

const BINDINGS = ['classic', 'native'] as const;
type Kind = (typeof BINDINGS)[number];

const bindingOf = (kind: Kind) => (kind === 'classic' ? createClassicBinding(ts) : native);

function open(kind: Kind, root: string): ProgramView {
  const binding = bindingOf(kind);
  const view = binding.openView(binding.resolveProject({ cwd: root }));
  opened.push(view);
  return view;
}

const errorsOf = (view: ProgramView, root: string) => new Analyzer(view, { root, validation: 'strict' }).extractAllErrors();

/** The messages of the project on one binding, sorted: the order of the files is the program's. */
const messagesOf = (view: ProgramView, root: string): string[] => errorsOf(view, root).map((error) => error.message).sort();

function expectOnBoth(root: string, expected: readonly string[]): void {
  for (const kind of BINDINGS) expect(messagesOf(open(kind, root), root), kind).toEqual([...expected].sort());
}

/** One needed broken import, for the projects that test what raises nothing. */
const NEEDED = containerFile(["import { Logger } from './logger';"], ['{ token: Logger }'], 'Needed');
const NEEDED_ERROR = unresolvedAt('src/needed.ts', NEEDED, './logger', needsExtension('./logger'));

/** A container that provides an interface with the `Service` that `declarations` give, over the broken `Logger`. */
function constClass(declarations: string, name: string): string {
  return containerFile(
    ["import { Logger } from './logger';", 'interface IService {}', declarations],
    ['{ token: useInterface<IService>(), provider: Service }'],
    name,
  );
}

/**
 * A view of the program of `view` that records the files whose semantic diagnostics are asked, or that has no such method
 * when `asked` is absent.
 */
function spied(kind: Kind, view: ProgramView, asked?: string[]): ProgramView {
  const record = (file: unknown): void => {
    asked?.push(path.basename(typeof file === 'string' ? file : (file as ts.SourceFile).fileName));
  };
  if (kind === 'classic') {
    const program = programOf<ts.Program>(view);
    const getSemanticDiagnostics = asked === undefined ? undefined : (file: ts.SourceFile) => {
      record(file);
      return program.getSemanticDiagnostics(file);
    };
    return createClassicBinding(ts).viewOf({ ...program, getSemanticDiagnostics } as unknown as ts.Program);
  }
  const program = programOf<NativeProgram & { getSemanticDiagnostics(file: string): readonly unknown[] }>(view);
  return native.viewOf({
    getProject: () => program.getProject(),
    getSourceFile: (fileName) => program.getSourceFile(fileName),
    getSourceFileNames: () => program.getSourceFileNames(),
    isSourceFileDefaultLibrary: (file) => program.isSourceFileDefaultLibrary(file),
    getResolvedModuleFromModuleSpecifier: (specifier, fileName) => program.getResolvedModuleFromModuleSpecifier!(specifier, fileName),
    ...(asked === undefined ? {} : {
      getSemanticDiagnostics: (file: string) => {
        record(file);
        return program.getSemanticDiagnostics(file);
      },
    }),
  } as NativeProgram);
}

/**
 * A healthy project of `n` registered classes, each imported from its own file, which imports what the class takes from a
 * third one. A JavaScript file with no types and a side-effect import are healthy too.
 */
function importedClasses(n: number): string {
  const names = Array.from({ length: n }, (_, index) => `C${index}`);
  const files: Record<string, string> = {
    'src/legacy.js': 'export class Legacy {}\n',
    'src/container.ts': containerFile(
      [
        "import './styles.css';",
        "import { Legacy } from './legacy.js';",
        ...names.map((name) => `import { ${name} } from './${name}.js';\nimport { Dep${name} } from './dep${name}.js';`),
      ],
      names.flatMap((name) => [`{ token: ${name} }`, `{ token: Dep${name} }`]),
    ),
  };
  for (const name of names) {
    files[`src/${name}.ts`] = `import { Dep${name} } from './dep${name}.js';\nexport class ${name} { constructor(public d: Dep${name}) {} }\n`;
    files[`src/dep${name}.ts`] = `export class Dep${name} {}\n`;
  }
  return writeProject(files);
}

/**
 * A healthy project of `n` interfaces provided by an imported class and `n` `resolve` calls, in another file, of imported classes
 * registered as `{ token }`. `first` is the provider name `C0` is imported under.
 */
function calledClasses(n: number, first = 'C0'): string {
  const indexes = Array.from({ length: n }, (_, index) => index);
  const files: Record<string, string> = {
    'src/types.ts': indexes.map((index) => `export interface I${index} {}\n`).join(''),
    'src/container.ts': containerFile(
      [
        ...indexes.map((index) => `import { ${index === 0 ? first : `C${index}`} } from './c${index}.js';`),
        ...indexes.map((index) => `import { D${index} } from './d${index}.js';`),
        `import type { ${indexes.map((index) => `I${index}`).join(', ')} } from './types.js';`,
      ],
      indexes.flatMap((index) => [`{ token: useInterface<I${index}>(), provider: ${index === 0 ? first : `C${index}`} }`, `{ token: D${index} }`]),
    ),
    'src/main.ts': [
      "import { App } from './container.js';",
      ...indexes.map((index) => `import { D${index} } from './d${index}.js';`),
      ...indexes.map((index) => `export const r${index} = App.resolve(D${index});`),
      '',
    ].join('\n'),
  };
  for (const index of indexes) {
    files[`src/c${index}.ts`] = `export class C${index} {}\n`;
    files[`src/d${index}.ts`] = `export class D${index} {}\n`;
  }
  return writeProject(files);
}

/** The requests to the native compiler of the analysis of `analyzed` files of `root`, by method. */
function requestsOf(root: string, readsImports: boolean, analyzed: readonly string[] = ['container.ts']): Record<string, number> {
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
    const read = readsImports ? view : { ...view, compilerFailure: undefined };
    const analyzer = new ViewAnalyzer(read, { root, validation: 'strict' });
    for (const file of analyzed) expect(analyzer.extractForFile(`${root}/src/${file}`).errors).toEqual([]);
    return requests;
  } finally {
    client.apiRequest = apiRequest;
    snapshot.dispose();
    api.close();
  }
}

/** What reading the imports adds to the requests of a healthy project of `n` imported classes. */
function addedRequests(n: number, root = importedClasses(n), analyzed?: readonly string[]): Record<string, number> {
  const without = requestsOf(root, false, analyzed);
  return Object.fromEntries(
    Object.entries(requestsOf(root, true, analyzed))
      .map(([method, count]) => [method, count - (without[method] ?? 0)] as const)
      .filter(([, count]) => count !== 0),
  );
}

describe('an import of a tsconfig project that names no module', () => {
  it('calls and providers', () => {
    const wrong = calledClasses(1, 'Missing');
    expect(messagesOf(open('native', wrong), wrong)).toEqual([expect.stringMatching(/^NEO_CONFIG_UNSUPPORTED: unresolved-import "Missing" /)]);

    const analyzed = ['container.ts', 'main.ts'];
    const one = calledClasses(1);
    const twenty = calledClasses(20);
    expect(addedRequests(20, twenty, analyzed)).toEqual(addedRequests(1, one, analyzed));
    // The type of a provider is read with and without the imports, so the difference above cannot see its cost: the type reads
    // are counted on their own. One entry more is one read more, the argument of its `resolve`, and none for its provider.
    const typeReads = (root: string): number => requestsOf(root, true, analyzed).getTypeAtLocations ?? 0;
    expect(typeReads(twenty) - typeReads(one)).toBe(19);
  }, TIMEOUT);

  it('missing import', () => {
    const container = containerFile(
      ["import { Logger } from './services/logger';", "import { Gone } from './gone.js';", 'class Service { constructor(public gone: Gone) {} }'],
      ['{ token: Logger }', '{ token: Service }'],
    );
    const root = writeProject({ 'src/services/logger.ts': LOGGER, 'src/container.ts': container });

    expectOnBoth(root, [
      unresolvedAt('src/container.ts', container, './services/logger', needsExtension('./services/logger')),
      unresolvedAt('src/container.ts', container, './gone.js', noSuchModule('./gone.js')),
    ]);
  }, TIMEOUT);

  it('two uses', () => {
    const container = containerFile(
      ["import { Logger } from './logger';", 'interface ILog {}'],
      ['{ token: Logger }', '{ token: useInterface<ILog>(), provider: Logger }'],
    );
    const root = writeProject({ 'src/logger.ts': LOGGER, 'src/container.ts': container });

    expectOnBoth(root, [unresolvedAt('src/container.ts', container, './logger', needsExtension('./logger'))]);
  }, TIMEOUT);

  it('ts-ignore', () => {
    const ignored = containerFile(['// @ts-ignore', "import { Logger } from './logger';"], ['{ token: Logger }']);
    const root = writeProject({ 'src/logger.ts': LOGGER, 'src/container.ts': ignored });
    expectOnBoth(root, [unresolvedAt('src/container.ts', ignored, './logger', NO_DIAGNOSTIC)]);

    // A program that gives no diagnostics gets the same sentence.
    const plain = writeProject({ 'src/logger.ts': LOGGER, 'src/needed.ts': NEEDED });
    for (const kind of BINDINGS) {
      const view = spied(kind, open(kind, plain));
      expect(messagesOf(view, plain), kind).toEqual([unresolvedAt('src/needed.ts', NEEDED, './logger', NO_DIAGNOSTIC)]);
    }
  }, TIMEOUT);

  it('positions', () => {
    const files = {
      token: containerFile(["import { Logger } from './logger';"], ['{ token: Logger }'], 'Token'),
      argument: containerFile(["import { ILog } from './log';", 'class Impl {}'], ['{ token: useInterface<ILog>(), provider: Impl }'], 'Argument'),
      provider: containerFile(
        ["import { Impl } from './impl';", "import { Other } from './other';", 'interface IProvided {}', 'interface IOther {}'],
        ['{ token: useInterface<IProvided>(), provider: Impl }', '{ token: useInterface<IOther>(), provider: Other, useFactory: false }'],
        'Provider',
      ),
      dependencies: containerFile(
        ["import { Dep } from './dep';", 'interface IMade {}'],
        ['{ token: useInterface<IMade>(), provider: () => ({}), useFactory: true, dependencies: [Dep] }'],
        'Dependencies',
      ),
      // The second alias names no token for another reason: its error stays.
      existing: containerFile(
        ["import { Target } from './target';", 'interface IAlias {}', 'interface IOdd {}', 'const odd = 1;'],
        ['{ token: useInterface<IAlias>(), useExisting: Target }', '{ token: useInterface<IOdd>(), useExisting: odd }'],
        'Existing',
      ),
      // The alias's own token is over the broken type, written so or through a constant.
      aliasToken: containerFile(["import { ILog } from './log';", 'class Target {}'], ['{ token: useInterface<ILog>(), useExisting: Target }'], 'AliasToken'),
      aliasHeld: containerFile(
        ["import { ILog } from './log';", 'class Target {}', 'const LOG = useInterface<ILog>();'],
        ['{ token: LOG, useExisting: Target }'],
        'AliasHeld',
      ),
      constructed: containerFile(["import { Service } from './service.js';"], ['{ token: Service }'], 'Constructed'),
      based: containerFile(["import { Child } from './child.js';"], ['{ token: Child }'], 'Based'),
      // The token is held in a variable of another file.
      held: containerFile(["import { LOG } from './tokens.js';", 'class Held {}'], ['{ token: LOG, provider: Held }'], 'HeldToken'),
      // A class expression a const holds is a provider like a declared class.
      held1: constClass('const Service = class { constructor(public logger: Logger) {} };', 'Expression'),
      held2: constClass('const Service = class { constructor(public logger?: Logger) {} };', 'Optional'),
      held3: constClass('const Service = class extends Logger {};', 'Mixin'),
      held4: constClass('const Middle = class { constructor(public logger: Logger) {} };\nclass Service extends Middle {}', 'Extended'),
      generic: constClass('class Base<T> { constructor(public item: T) {} }\nclass Service extends Base<Logger> {}', 'Generic'),
      // The errors of another position of the same registration stay.
      parameters: constClass('class Service { constructor(public logger: Logger, public other: { a: 1 }) {} }', 'Parameters'),
      inherited: constClass('class Base { constructor(public logger: Logger, public other: { a: 1 }) {} }\nclass Service extends Base {}', 'Inherited'),
      dependencies2: containerFile(
        ["import { Logger } from './logger';", 'interface IMade {}'],
        ['{ token: useInterface<IMade>(), provider: () => ({}), useFactory: true, dependencies: [\'key\', Logger] }'],
        'OtherDependency',
      ),
      expression: containerFile(["import { Logger } from './logger';", 'const Odd = class {};'], ['{ token: Odd, provider: Logger }'], 'OtherToken'),
    };
    const tokens = [
      "import { useInterface } from '@djodjonx/neosyringe';",
      "import { IHeld } from './held-type';",
      'export const LOG = useInterface<IHeld>();',
      '',
    ].join('\n');
    const service = "import { Logger } from './logger';\nexport class Service { constructor(public logger: Logger) {} }\n";
    const child = "import { Base } from './base';\nexport class Child extends Base {}\n";
    const root = writeProject({
      ...Object.fromEntries(Object.entries(files).map(([name, text]) => [`src/${name}.ts`, text])),
      'src/logger.ts': LOGGER,
      'src/log.ts': 'export interface ILog {}\n',
      'src/impl.ts': 'export class Impl {}\n',
      'src/other.ts': 'export class Other {}\n',
      'src/dep.ts': 'export class Dep {}\n',
      'src/target.ts': 'export class Target {}\n',
      'src/base.ts': 'export class Base {}\n',
      'src/held-type.ts': 'export interface IHeld {}\n',
      'src/tokens.ts': tokens,
      'src/service.ts': service,
      'src/child.ts': child,
    });
    const at = (file: string, source: string, specifier: string): string =>
      unresolvedAt(`src/${file}.ts`, source, specifier, needsExtension(specifier));

    expectOnBoth(root, [
      at('token', files.token, './logger'),
      at('argument', files.argument, './log'),
      at('provider', files.provider, './impl'),
      at('provider', files.provider, './other'),
      at('dependencies', files.dependencies, './dep'),
      at('existing', files.existing, './target'),
      'NEO_CONFIG_UNSUPPORTED: useExisting must name a token: a class, useInterface<T>() or a variable that holds one.',
      at('aliasToken', files.aliasToken, './log'),
      at('aliasHeld', files.aliasHeld, './log'),
      at('service', service, './logger'),
      at('child', child, './base'),
      at('tokens', tokens, './held-type'),
      ...(['held1', 'held2', 'held3', 'held4', 'generic', 'parameters', 'inherited', 'dependencies2', 'expression'] as const)
        .map((file) => at(file, files[file], './logger')),
      // One for each of `parameters`, `inherited` and `dependencies2`. A refused parameter names itself and its class.
      "NEO_TOKEN_UNSUPPORTED: anonymous-object, parameter 'other' of 'Service'",
      "NEO_TOKEN_UNSUPPORTED: anonymous-object, parameter 'other' of 'Service'",
      'NEO_TOKEN_UNSUPPORTED: anonymous-object',
      'NEO_TOKEN_UNSUPPORTED: class-expression',
    ]);
  }, TIMEOUT);

  it('unneeded', () => {
    const container = containerFile(
      [
        "import { Unused } from './unused';",
        "import { Body } from './body';",
        "import { Param } from './param';",
        "import { makeValue } from './value';",
        "import { makeThing } from './maker';",
        "import { Outer } from './outer';",
        "import { shared } from './shared';",
        'interface IBody {}',
        'interface IParam {}',
        'interface IValue {}',
        'interface IThing {}',
        "import { useProperty } from '@djodjonx/neosyringe';",
        'interface IArrow {}',
        'interface IExpression {}',
        'interface IReturns {}',
        'interface IIgnored {}',
        'class Owner { constructor(public name: any, public other: any) {} }',
      ],
      [
        '{ token: useInterface<IBody>(), provider: () => new Body(), useFactory: true, dependencies: [] }',
        '{ token: useInterface<IParam>(), provider: (context: Param) => ({}), useFactory: true, dependencies: [] }',
        '{ token: useInterface<IValue>(), useValue: makeValue() }',
        '{ token: useInterface<IThing>(), provider: makeThing, useFactory: true, dependencies: [] }',
        // A function literal and the provider of a property token are factories with no `useFactory`.
        '{ token: useInterface<IArrow>(), provider: () => new Body(), dependencies: [] }',
        '{ token: useInterface<IExpression>(), provider: function () { return new Body(); }, dependencies: [] }',
        '{ token: useInterface<IReturns>(), provider: (): Param => ({}), dependencies: [] }',
        "{ token: useProperty<string>(Owner, 'name'), provider: () => new Body().name, dependencies: [] }",
        "{ token: useProperty<string>(Owner, 'other'), provider: makeThing, dependencies: [] }",
        // The provider beside a value is not read.
        '{ token: useInterface<IIgnored>(), provider: Body, useValue: 1 }',
      ],
    ).replace('  injections', '  useContainer: Outer,\n  extends: [shared],\n  injections');
    const root = writeProject({ 'src/logger.ts': LOGGER, 'src/needed.ts': NEEDED, 'src/container.ts': container });

    // The imported partial is refused as it was: an `extends` element is written inline.
    expectOnBoth(root, [
      NEEDED_ERROR,
      'NEO_CONFIG_UNSUPPORTED: an extends element must be written inline in defineBuilderConfig. '
      + 'Share registrations with definePartialConfig and list the partial in extends.',
    ]);

    // A package the compiler does not find: the markers are not needed imports, only what they are given is.
    const marked = [
      "import { defineBuilderConfig, useInterface, useProperty } from '@djodjonx/neosyringe';",
      'interface ILog {}',
      'class Impl { constructor(public name?: string) {} }',
      'export const App = defineBuilderConfig({',
      '  injections: [',
      '    { token: useInterface<ILog>(), provider: Impl },',
      "    { token: useProperty<string>(Impl, 'name'), provider: () => 'x', useFactory: true, dependencies: [] },",
      '  ],',
      '});',
      '',
    ].join('\n');
    const unfound = writeProject({ 'src/logger.ts': LOGGER, 'src/needed.ts': NEEDED, 'src/container.ts': marked });
    rmSync(path.join(unfound, 'node_modules'), { recursive: true });

    expectOnBoth(unfound, [NEEDED_ERROR]);
  }, TIMEOUT);

  it('untyped', () => {
    const container = containerFile(
      ["import { Legacy } from './legacy.js';", "import { Widget } from 'virtual:widget';", "import { View } from './App.vue';"],
      ['{ token: Legacy }', '{ token: Widget }', '{ token: View }'],
    );
    const root = writeProject({
      'src/logger.ts': LOGGER,
      'src/needed.ts': NEEDED,
      'src/container.ts': container,
      'src/legacy.js': 'export class Legacy {}\n',
      'src/ambient.d.ts': "declare module 'virtual:widget' { export class Widget {} }\ndeclare module '*.vue' { export class View {} }\n",
    });

    expectOnBoth(root, [NEEDED_ERROR, 'NEO_TOKEN_UNSUPPORTED: anonymous-object']);
  }, TIMEOUT);

  it('asked', () => {
    const container = containerFile(
      ["import { Service } from './service.js';", "import { Legacy } from './legacy.js';", "import { Unused } from './unused';"],
      ['{ token: Service }', '{ token: Legacy }'],
    );
    const service = "import { Logger } from './logger';\nexport class Service { constructor(public logger: Logger) {} }\n";
    const broken = writeProject({
      'src/logger.ts': LOGGER,
      'src/container.ts': container,
      'src/service.ts': service,
      'src/legacy.js': 'export class Legacy {}\n',
    });
    const healthy = writeProject({
      'src/logger.ts': LOGGER,
      'src/container.ts': containerFile(["import { Logger } from './logger.js';"], ['{ token: Logger }']),
    });

    for (const kind of BINDINGS) {
      const asked: string[] = [];
      expect(messagesOf(spied(kind, open(kind, broken), asked), broken), kind).toEqual([
        'NEO_TOKEN_UNSUPPORTED: anonymous-object',
        unresolvedAt('src/service.ts', service, './logger', needsExtension('./logger')),
      ]);
      expect([...new Set(asked)], kind).toEqual(['service.ts']);

      const none: string[] = [];
      expect(messagesOf(spied(kind, open(kind, healthy), none), healthy), kind).toEqual([]);
      expect(none, kind).toEqual([]);
    }

    // Classes of their own files: what 20 registrations add is what 1 adds. One request names the imports of the whole program,
    // one asks how the import of the JavaScript file, which has no symbol, resolved.
    const added = { getSourceFileNames: 1, getSymbolsAtLocations: 1, getResolvedModuleFromModuleSpecifier: 1 };
    expect([addedRequests(1), addedRequests(20)]).toEqual([added, added]);
  }, TIMEOUT);

  it('other file', () => {
    const container = containerFile(
      ["import { Service } from './service.js';", "import { Dep } from './barrel.js';"],
      ['{ token: Service }', '{ token: Dep }'],
    );
    const service = "import { Logger } from './logger';\nexport class Service { constructor(public logger: Logger) {} }\n";
    const barrel = "export * from './dep';\n";
    const root = writeProject({
      'src/logger.ts': LOGGER,
      'src/dep.ts': 'export class Dep {}\n',
      'src/barrel.ts': barrel,
      'src/service.ts': service,
      'src/container.ts': container,
    });

    for (const kind of BINDINGS) {
      const found = errorsOf(open(kind, root), root)
        .map((error) => [error.message, error.origin.file, error.origin.start, error.origin.length])
        .sort();
      const at = (file: string, source: string, specifier: string): unknown[] => {
        const { start, length } = specifierSpan(source, specifier);
        return [unresolvedAt(file, source, specifier, needsExtension(specifier)), `${root}/${file}`, start, length];
      };
      expect(found, kind).toEqual([at('src/barrel.ts', barrel, './dep'), at('src/service.ts', service, './logger')].sort());

      // The view a build asks a session for, of one entry, gives the compiler's reason too.
      const binding = bindingOf(kind);
      const session = binding.openSession(binding.resolveProject({ cwd: root }));
      try {
        expect(messagesOf(session.view({ entry: `${root}/src/container.ts` }), root), kind).toEqual(found.map(([message]) => message));
      } finally {
        session.close();
      }
    }
  }, TIMEOUT);
});
