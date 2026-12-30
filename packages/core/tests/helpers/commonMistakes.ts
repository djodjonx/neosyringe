/**
 * The projects of the common mistakes of #588, and what each one says: the tests of the CLI, of the plugin and of the editor
 * write the same projects and expect the same texts, origins and fixes.
 */
import { containerFile, noSuchModule, unresolvedNameAt } from './unresolvedProject';

export { noSuchModule };

/** One error as a tool shows it: its file, the offset it starts at, its message and a part of its fix. */
export interface Expected {
  readonly file: string;
  readonly start: number;
  readonly message: string;
  readonly fix: string;
  /** `A -> B`, when the case checks the dependency chain. */
  readonly chain?: string;
}

export interface Mistake {
  readonly files: Readonly<Record<string, string>>;
  /** In the order of their files. */
  readonly errors: readonly Expected[];
}

/** 1-based line and column of an offset. */
export function lineColumn(source: string, offset: number): { line: number; column: number } {
  const before = source.slice(0, offset).split('\n');
  return { line: before.length, column: before.at(-1)!.length + 1 };
}

const NOT_DECLARED = 'The name is not declared or imported here.';
export const DECLARE_FIX = 'Declare the name here, or import it from a module that exports it.';

const PROVIDER_REGISTRATION = '{ token: useInterface<ILog>(), provider: Logger }';
const undeclaredFiles = (imports: (name: string) => string[]): Record<string, string> => ({
  'src/inope.ts': containerFile(imports('INope'), ['{ token: useInterface<INope>() }'], 'INopeApp'),
  'src/nope.ts': containerFile(imports('Nope'), ['{ token: Nope }'], 'NopeApp'),
  'src/provider.ts': containerFile([...imports('Logger'), 'interface ILog {}'], [PROVIDER_REGISTRATION], 'ProviderApp'),
});

/** `token: Nope`, `token: useInterface<INope>()` and `provider: X` that nothing declares. */
export function undeclared(): Mistake {
  const files = undeclaredFiles(() => []);
  const expected = (file: string, name: string, registration: string, at: string, code: string): Expected => {
    const source = files[file]!;
    const start = source.indexOf(registration) + registration.indexOf(at);
    const named = source.indexOf(registration) + registration.indexOf(name, registration.indexOf(':'));
    const message = unresolvedNameAt(file, source, name, named, NOT_DECLARED).replace('NEO_TOKEN_UNSUPPORTED', code);
    return { file, start, message, fix: DECLARE_FIX };
  };
  return {
    files,
    errors: [
      expected('src/inope.ts', 'INope', '{ token: useInterface<INope>() }', '{', 'NEO_TOKEN_UNSUPPORTED'),
      expected('src/nope.ts', 'Nope', '{ token: Nope }', '{', 'NEO_TOKEN_UNSUPPORTED'),
      expected('src/provider.ts', 'Logger', PROVIDER_REGISTRATION, 'Logger', 'NEO_CONFIG_UNSUPPORTED'),
    ],
  };
}

/** The same project once each name is imported. */
export function declared(): Readonly<Record<string, string>> {
  return {
    ...undeclaredFiles((name) => [`import { ${name} } from './decl.js';`]),
    'src/decl.ts': 'export interface INope {}\nexport class Nope {}\nexport class Logger {}\n',
  };
}

/** `token: Reel`, imported from a module that does not export it. */
export function unexportedName(): Mistake {
  const source = containerFile(["import { Reel } from './r.js';"], ['{ token: Reel }']);
  const reason = `Module '"./r.js"' declares 'Reel' locally, but it is not exported.`;
  return {
    files: { 'src/container.ts': source, 'src/r.ts': 'class Reel {}\nexport class Other {}\n' },
    errors: [
      {
        file: 'src/container.ts',
        start: source.indexOf('{ token: Reel }'),
        message: unresolvedNameAt('src/container.ts', source, 'Reel', source.indexOf('Reel'), reason),
        fix: DECLARE_FIX,
      },
    ],
  };
}

const written = ({ parameter, resolve }: Askers, [ofParameter, ofResolve]: [Expected, Expected]): Expected[] => [
  ...(parameter ? [ofParameter] : []),
  ...(resolve ? [ofResolve] : []),
];

const PARTIAL_OR_BUILDER = 'is not registered in this builder nor its parents/extends';
const RESOLVE = 'App.resolve(';

/** Which of the two askers a project of a missing token writes. A build reports one kind at a time. */
export interface Askers {
  readonly parameter?: boolean;
  readonly resolve?: boolean;
}

/** `Repo<O>` missing where `Repo<U>` is registered: a parameter and a `resolve`. */
export function otherInstantiation({ parameter = true, resolve = true }: Askers = {}): Mistake {
  const source = containerFile(
    [
      'interface O {}',
      'interface U {}',
      'interface Repo<T> { get(): T }',
      'class RepoU implements Repo<U> { get(): U { return {}; } }',
      'class S { constructor(readonly repo: Repo<O>) {} }',
    ],
    ['{ token: useInterface<Repo<U>>(), provider: RepoU }', ...(parameter ? ['{ token: S }'] : [])],
  ) + (resolve ? 'App.resolve(useInterface<Repo<O>>());\n' : '');
  return {
    files: { 'src/container.ts': source },
    errors: written({ parameter, resolve }, [
      {
        file: 'src/container.ts',
        start: source.indexOf('{ token: S }') + 2,
        message: `Missing injection: 'Repo<O>' required by 'S' ${PARTIAL_OR_BUILDER}`,
        fix: "Register 'Repo<O>' in the same container as 'S'",
      },
      {
        file: 'src/container.ts',
        start: source.indexOf(RESOLVE),
        message: "NEO_MISSING_PROVIDER: 'Repo<O>' is not in container 'App'",
        fix: "Register 'Repo<O>' in this container",
      },
    ]),
  };
}

/** The lines every project of a missing `Repo<O>` starts with: only `Repo<U>` is registered. */
const REPO_LINES = [
  'interface O {}',
  'interface U {}',
  'interface Repo<T> { get(): T }',
  'class RepoU implements Repo<U> { get(): U { return {}; } }',
];
const REPO_U = '{ token: useInterface<Repo<U>>(), provider: RepoU }';

/** The error of the registration `registration`, written for `writtenBy`, that nothing gives a `Repo<O>`. */
function missingRepoO(source: string, registration: string, writtenBy: string, consumer: string): Expected {
  return {
    file: 'src/container.ts',
    start: source.indexOf(registration) + 2,
    message: `Missing injection: 'Repo<O>' required by '${writtenBy}' ${PARTIAL_OR_BUILDER}`,
    fix: `Register 'Repo<O>' in the same container as '${consumer}'`,
    chain: `${consumer} -> Repo<O>`,
  };
}

/** `Repo<O>` in the `dependencies` of two factories: written in place, and held by a variable. */
export function factoryEntry(): Mistake {
  const inPlace = '{ token: S, useFactory: true, provider: () => new S(), dependencies: [useInterface<Repo<O>>()] }';
  const held = '{ token: T, useFactory: true, provider: () => new T(), dependencies: [tok] }';
  const source = containerFile(
    [...REPO_LINES, 'class S {}', 'class T {}', 'const tok = useInterface<Repo<O>>();'],
    [REPO_U, inPlace, held],
  );
  return {
    files: { 'src/container.ts': source },
    errors: [missingRepoO(source, inPlace, 'S', 'S'), missingRepoO(source, held, 'T', 'T')],
  };
}

/** `Repo<O>` as the target of `useExisting`. */
export function aliasTarget(): Mistake {
  const alias = '{ token: useInterface<Al>(), useExisting: useInterface<Repo<O>>() }';
  const source = containerFile([...REPO_LINES, 'interface Al {}'], [REPO_U, alias]);
  return { files: { 'src/container.ts': source }, errors: [missingRepoO(source, alias, 'useInterface<Al>()', 'Al')] };
}

const TWIN = ". Another 'Logger' is registered: the missing one is declared in src/b.ts, the registered one in src/a.ts";

/** A `Logger` missing where the `Logger` of another file is registered: a parameter and a `resolve`. */
export function sameNameOtherFile({ parameter = true, resolve = true }: Askers = {}): Mistake {
  const source = containerFile(
    [
      "import type { Logger } from './a.js';",
      "import type { Logger as Other } from './b.js';",
      "import { S } from './s.js';",
      'class Impl implements Logger { a(): void {} }',
    ],
    ['{ token: useInterface<Logger>(), provider: Impl }', ...(parameter ? ['{ token: S }'] : [])],
  ) + (resolve ? 'App.resolve(useInterface<Other>());\n' : '');
  return {
    files: {
      'src/a.ts': 'export interface Logger { a(): void }\n',
      'src/b.ts': 'export interface Logger { b(): void }\n',
      'src/s.ts': "import type { Logger } from './b.js';\nexport class S { constructor(readonly log: Logger) {} }\n",
      'src/container.ts': source,
    },
    errors: written({ parameter, resolve }, [
      {
        file: 'src/container.ts',
        start: source.indexOf('{ token: S }') + 2,
        message: `Missing injection: 'Logger' required by 'S' ${PARTIAL_OR_BUILDER}${TWIN}`,
        fix: "Register 'Logger' in the same container as 'S'",
      },
      {
        file: 'src/container.ts',
        start: source.indexOf(RESOLVE),
        message: `NEO_MISSING_PROVIDER: 'Logger' is not in container 'App'${TWIN}`,
        fix: "Register 'Logger' in this container",
      },
    ]),
  };
}

/** Two containers named `App` in one file. */
export function duplicateContainer(): Mistake {
  const first = containerFile(['class A {}'], ['{ token: A }']);
  const source = `${first}export const Again = defineBuilderConfig({\n  name: 'App',\n  injections: [],\n});\n`;
  const message = "Duplicate container name 'App' in this file.\nEach container must have a unique 'name' field within the same file.\n"
    + `First occurrence: line ${lineColumn(source, source.indexOf('defineBuilderConfig({')).line}\n`
    + `Second occurrence: line ${lineColumn(source, source.lastIndexOf('defineBuilderConfig({')).line}`;
  return {
    files: { 'src/container.ts': source },
    errors: [
      {
        file: 'src/container.ts',
        start: source.lastIndexOf('defineBuilderConfig({'),
        message,
        fix: 'Rename the name of one of the two containers',
      },
    ],
  };
}
