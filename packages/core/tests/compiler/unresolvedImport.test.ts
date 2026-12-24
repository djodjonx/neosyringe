import { rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import * as ts from 'typescript';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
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
beforeAll(async () => {
  const [sync, astModule, is, fs] = await Promise.all([
    import('typescript-native/sync'),
    import('typescript-native/ast'),
    import('typescript-native/ast/is'),
    import('typescript-native/fs'),
  ]);
  const { version } = createRequire(import.meta.url)('typescript-native/package.json') as { version: string };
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

describe('an import of a tsconfig project that names no module', () => {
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
      constructed: containerFile(["import { Service } from './service.js';"], ['{ token: Service }'], 'Constructed'),
      based: containerFile(["import { Child } from './child.js';"], ['{ token: Child }'], 'Based'),
      // The token is held in a variable of another file.
      held: containerFile(["import { LOG } from './tokens.js';", 'class Held {}'], ['{ token: LOG, provider: Held }'], 'HeldToken'),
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
      at('service', service, './logger'),
      at('child', child, './base'),
      at('tokens', tokens, './held-type'),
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
      ],
      [
        '{ token: useInterface<IBody>(), provider: () => new Body(), useFactory: true, dependencies: [] }',
        '{ token: useInterface<IParam>(), provider: (context: Param) => ({}), useFactory: true, dependencies: [] }',
        '{ token: useInterface<IValue>(), useValue: makeValue() }',
        '{ token: useInterface<IThing>(), provider: makeThing, useFactory: true, dependencies: [] }',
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
      'class Impl {}',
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
