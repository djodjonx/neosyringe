import * as ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import { fixHintOf, fixHintOfError } from '../../src/analyzer/errors/actionableDiagnostic';
import type { DiagnosticReason } from '../../src/model/graph';
import { Analyzer } from '../../src/analyzer/index';
import { createClassicBinding } from '../../src/bindings/typescript-classic';
import type { ProgramView } from '../../src/compiler';
import { GraphValidator } from '../../src/generator';
import { removeProjects, writeProject } from '../helpers/unresolvedProject';

// One test per acceptance line of the contract. Every source is a real project read by the real analyzer.

const TIMEOUT = 120_000;

const reasonOf = (name: string): DiagnosticReason => name as DiagnosticReason;

const opened: ProgramView[] = [];
afterEach(() => {
  for (const view of opened.splice(0)) view.close();
  removeProjects();
});

function analyzerOf(files: Record<string, string>): Analyzer {
  const root = writeProject(files);
  const binding = createClassicBinding(ts);
  const view = binding.openView(binding.resolveProject({ cwd: root }));
  opened.push(view);
  return new Analyzer(view, { root, validation: 'strict' });
}

interface Seen {
  code: string | undefined;
  message: string;
  chain: string[] | undefined;
  fix: string | undefined;
}

const errorsOfFiles = (files: Record<string, string>): Seen[] =>
  analyzerOf(files).extractAllErrors().map((error) => ({
    code: error.code,
    message: error.message,
    chain: error.context?.chain,
    fix: fixHintOfError(error),
  }));

const IMPORT = "import { defineBuilderConfig, useInterface, useProperty } from '@djodjonx/neosyringe';";

const container = (declarations: string, registrations: string, imports = ''): string =>
  `${IMPORT}\n${imports}\n${declarations}\nexport const app = defineBuilderConfig({ name: 'App', injections: [${registrations}] });\n`;

const errorsOf = (declarations: string, registrations: string): Seen[] =>
  errorsOfFiles({ 'src/container.ts': container(declarations, registrations) });

const propertyFix = (owner: string, param: string): string =>
  `Register useProperty(${owner}, '${param}') with a factory that returns the value, not useValue: ` +
  `{ token: useProperty(${owner}, '${param}'), useFactory: true, dependencies: [], provider: () => value }.`;

const unnamedFix = (param: string): string => `Declare the class with a name, then use a property token for '${param}' with a factory.`;

const arrayFix = (owner: string, param: string): string =>
  `Register each element for '${param}' with multi: true, then register '${owner}' under the same token with a factory ` +
  '(useFactory: true) whose dependencies hold { all: ... }.';

const objectFix = (owner: string, param: string): string =>
  `Declare an interface for the type of '${param}' in '${owner}', type the parameter with it and register it with ` +
  'useInterface<T>(). For an array, do so for the element: register it with multi: true and give ' +
  `'${owner}' a factory whose dependencies hold { all: ... }.`;

const missing = (dependency: string, consumer: string, fix: string): Seen => ({
  code: 'NEO_MISSING_PROVIDER',
  message: `Missing injection: '${dependency}' required by '${consumer}' is not registered in this builder nor its parents/extends`,
  chain: [consumer.replace(/^useInterface<(.*)>\(\)$/, '$1'), dependency],
  fix,
});

const refused = (param: string, owner: string | undefined, fix: string): Seen => ({
  code: 'NEO_TOKEN_UNSUPPORTED',
  message: `NEO_TOKEN_UNSUPPORTED: anonymous-object, parameter '${param}'${owner === undefined ? '' : ` of '${owner}'`}`,
  chain: undefined,
  fix,
});

describe('a parameter nothing provides', () => {
  it('primitive', () => {
    const shapes: Array<[type: string, token: string]> = [
      ['string', 'string'],
      ['number', 'number'],
      ['boolean', 'boolean'],
      ["'x'", 'Literal'],
      ["'x' | 'y'", 'Union'],
      ['E', 'E'],
      ['[string, number]', 'Tuple'],
      ['string[]', 'Array'],
      ['readonly string[]', 'Array'],
      ['E[]', 'Array'],
      ["('x' | 'y')[]", 'Array'],
      ['(I | null)[]', 'Array'],
      ['string[][]', 'Array'],
    ];
    for (const [type, token] of shapes) {
      expect(errorsOf(`interface I { x: 1 }\nenum E { a, b }\nclass A { constructor(public p: ${type}) {} }`, '{ token: A }'), type).toEqual([
        missing(token, 'A', propertyFix('A', 'p')),
      ]);
    }
    // The class of the advice is the provider; the chain keeps the token.
    expect(errorsOf('interface I {}\nclass A { constructor(public p: string) {} }', '{ token: useInterface<I>(), provider: A }')).toEqual([
      { ...missing('string', 'useInterface<I>()', propertyFix('A', 'p')), chain: ['I', 'string'] },
    ]);
    // A second parameter of the same type, and a parameter inherited from a base class.
    expect(errorsOf('class A { constructor(public p: string, public q: string) {} }', '{ token: A }').map((error) => error.fix)).toEqual([
      propertyFix('A', 'p'),
      propertyFix('A', 'q'),
    ]);
    expect(errorsOf('class Base { constructor(public p: string) {} }\nclass A extends Base {}', '{ token: A }')).toEqual([
      missing('string', 'A', propertyFix('A', 'p')),
    ]);
  }, TIMEOUT);

  it('unnamed class', () => {
    const expression = 'interface K {}\nconst A = class { constructor(public p: string) {} };';
    expect(errorsOf(expression, '{ token: useInterface<K>(), provider: A }').map((error) => error.fix)).toEqual([unnamedFix('p')]);
    expect(
      errorsOfFiles({
        'src/anon.ts': 'export default class { constructor(public p: string) {} }\n',
        'src/container.ts': container('', '{ token: Anon }', "import Anon from './anon.js';"),
      }).map((error) => error.fix),
    ).toEqual([unnamedFix('p')]);
  }, TIMEOUT);

  it('class array', () => {
    for (const declaration of ['interface I { x: 1 }', 'class I { x = 1 }', 'type I = { x: 1 };']) {
      expect(errorsOf(`${declaration}\nclass A { constructor(public p: I[]) {} }`, '{ token: A }'), declaration).toEqual([
        missing('Array', 'A', arrayFix('A', 'p')),
      ]);
    }
  }, TIMEOUT);

  it('object literal', () => {
    for (const type of ['{ url: string }', '{ url: string }[]']) {
      expect(errorsOf(`class A { constructor(public p: ${type}) {} }`, '{ token: A }'), type).toEqual([
        refused('p', 'A', objectFix('A', 'p')),
      ]);
    }
  }, TIMEOUT);

  it('refused shapes', () => {
    for (const type of ['{ a: 1 } | string', '[{ a: 1 }]']) {
      expect(errorsOf(`class A { constructor(public p: ${type}) {} }`, '{ token: A }'), type).toEqual([
        refused('p', 'A', propertyFix('A', 'p')),
      ]);
    }
    for (const type of ['() => void', 'Record<string, string>', 'Box<{ a: 1 }>']) {
      expect(errorsOf(`interface Box<T> { v: T }\nclass A { constructor(public p: ${type}) {} }`, '{ token: A }'), type).toEqual([
        {
          code: 'NEO_TOKEN_UNSUPPORTED',
          message: 'NEO_TOKEN_UNSUPPORTED: anonymous-object',
          chain: undefined,
          fix: expect.stringContaining('interface Handler { (event: string): void }'),
        },
      ]);
    }
  }, TIMEOUT);

  it('advice works', () => {
    const app = (params: string, extra = ''): string => `${extra}\nclass A { constructor(${params}) {} }`;
    // The registration the fix writes is taken from its text, so a fix that advises something else fails here.
    const properties: Array<[declarations: string, registration: string]> = [
      [app('public p: string'), '{ token: A }'],
      [app('public p: string[]'), '{ token: A }'],
      [app('public p: { a: 1 } | string'), '{ token: A }'],
      [app('public p: [{ a: 1 }]'), '{ token: A }'],
      [app('public p: string', 'interface K {}'), '{ token: useInterface<K>(), provider: A }'],
      ['class Base { constructor(public p: string) {} }\nclass A extends Base {}', '{ token: A }'],
    ];
    for (const [declarations, registration] of properties) {
      const [before] = errorsOf(declarations, registration);
      const advised = /\{ token: useProperty\(.*provider: \(\) => value \}/.exec(before?.fix ?? '')?.[0];
      expect(advised, `${declarations}: ${before?.fix}`).toBeDefined();
      const applied = advised!.replace('() => value', '() => null as never');
      expect(errorsOf(declarations, `${applied}, ${registration}`), declarations).toEqual([]);
    }

    // An array of an interface: the contributions, then the class behind a factory that reads them.
    const items = "interface I { url: string }\nclass One implements I { url = '' }\nclass A { constructor(public p: I[]) {} }";
    const contribution = '{ token: useInterface<I>(), provider: One, multi: true }';
    expect(errorsOf(items, `${contribution}, { token: A }`).map((error) => error.fix)).toEqual([arrayFix('A', 'p')]);
    const factory = '{ token: A, useFactory: true, dependencies: [{ all: useInterface<I>() }], provider: (c) => new A(c.resolveAll(useInterface<I>())) }';
    expect(errorsOf(items, `${contribution}, ${factory}`)).toEqual([]);

    // An object literal: an interface for it, registered.
    expect(errorsOf(app('public p: { url: string }'), '{ token: A }').map((error) => error.fix)).toEqual([objectFix('A', 'p')]);
    const named = app('public p: Options', 'interface Options { url: string }');
    const options = '{ token: useInterface<Options>(), useFactory: true, dependencies: [], provider: () => ({ url: "" }) }';
    expect(errorsOf(named, `${options}, { token: A }`)).toEqual([]);
  }, TIMEOUT);
});

const BAR = 'export class Bar {}\n';
const CLOCK = 'export default class Clock {}\n';

describe('a class exported as default', () => {
  it('default export', () => {
    const consumer = {
      'src/bar.ts': BAR,
      'src/foo.ts': "import { Bar } from './bar.js';\nexport default class Foo { constructor(public bar: Bar) {} }\n",
      'src/container.ts': container('', '{ token: Imported }', "import Imported from './foo.js';"),
    };
    expect(errorsOfFiles(consumer)).toEqual([
      missing('Bar', 'Foo', "Register 'Bar' in the same container as 'Foo', in a parent container (useContainer) or in an extended partial."),
    ]);

    const dependency = {
      'src/clock.ts': CLOCK,
      'src/container.ts': container('class A { constructor(public c: Imported) {} }', '{ token: A }', "import Imported from './clock.js';"),
    };
    expect(errorsOfFiles(dependency)).toEqual([
      missing('Clock', 'A', "Register 'Clock' in the same container as 'A', in a parent container (useContainer) or in an extended partial."),
    ]);

    const cycle = {
      'src/first.ts': "import type { Second } from './second.js';\nexport default class First { constructor(public s: Second) {} }\n",
      'src/second.ts': "import First from './first.js';\nexport class Second { constructor(public f: First) {} }\n",
      'src/container.ts': container('', '{ token: First }, { token: Second }', "import First from './first.js';\nimport { Second } from './second.js';"),
    };
    expect(errorsOfFiles(cycle).map(({ message, chain }) => ({ message, chain }))).toEqual([
      { message: 'Circular dependency detected: First -> Second -> First', chain: ['First', 'Second', 'First'] },
    ]);

    const multiOnly = {
      'src/clock.ts': CLOCK,
      'src/foo.ts': "import Clock from './clock.js';\nexport default class Foo { constructor(public clock: Clock) {} }\n",
      'src/container.ts': container('', '{ token: Clock, multi: true }, { token: Foo }', "import Clock from './clock.js';\nimport Foo from './foo.js';"),
    };
    const [error, ...others] = errorsOfFiles(multiOnly);
    expect(others).toEqual([]);
    expect(error?.message).toMatch(/^Constructor parameter 'clock' of 'Foo' takes 'Clock', which only has multi: true/);
    expect(error?.chain).toEqual(['Foo', 'Clock']);
    expect(error?.fix).toBe("Register 'Clock' once without multi: true (a single provider), or read every contribution with resolveAll('Clock').");

    const unnamed = {
      'src/bar.ts': BAR,
      'src/anon.ts': "import { Bar } from './bar.js';\nexport default class { constructor(public bar: Bar) {} }\n",
      'src/container.ts': container('', '{ token: Anon }', "import Anon from './anon.js';"),
    };
    expect(errorsOfFiles(unnamed)).toEqual([
      missing('Bar', 'Anon', "Register 'Bar' in the same container as 'Anon', in a parent container (useContainer) or in an extended partial."),
    ]);
  }, TIMEOUT);

  it('default export a factory or an alias takes', () => {
    const register = (name: string, owner: string): string =>
      `Register '${name}' in the same container as '${owner}', in a parent container (useContainer) or in an extended partial.`;
    const imports = "import Imported from './clock.js';";
    const factory = (dependency: string): string =>
      `{ token: useInterface<K>(), useFactory: true, dependencies: [${dependency}], provider: () => ({}) }`;
    const taken: Array<[registration: string, fix: string]> = [
      [factory('Imported'), register('Clock', 'K')],
      [factory('{ all: Imported }'), register('Clock', 'K')],
      ['{ token: useInterface<K>(), useExisting: Imported }', register('Clock', 'K')],
    ];
    for (const [registration, fix] of taken) {
      expect(errorsOfFiles({ 'src/clock.ts': CLOCK, 'src/container.ts': container('interface K {}', registration, imports) }), registration).toEqual([
        { ...missing('Clock', 'useInterface<K>()', fix), chain: ['K', 'Clock'] },
      ]);
    }

    // A class with no name is called by the text the registration writes.
    const unnamed = {
      'src/anon.ts': 'export default class {}\n',
      'src/container.ts': container('interface K {}', factory('Anon'), "import Anon from './anon.js';"),
    };
    expect(errorsOfFiles(unnamed).map((error) => error.chain)).toEqual([['K', 'Anon']]);

    // An alias of a token that only has multi registrations.
    const multiAlias = {
      'src/clock.ts': CLOCK,
      'src/container.ts': container('interface K {}', '{ token: Imported, multi: true }, { token: useInterface<K>(), useExisting: Imported }', imports),
    };
    expect(errorsOfFiles(multiAlias).map(({ message, chain, fix }) => ({ message, chain, fix }))).toEqual([
      {
        message:
          "NEO_MULTI_REQUIRES_RESOLVE_ALL: alias 'useInterface<K>()' targets the multi token 'Clock'; an alias answers one object, use resolveAll on the target.",
        chain: ['K', 'Clock'],
        fix: "Use resolveAll('Clock') for a multi token: resolve() answers one object.",
      },
    ]);
  }, TIMEOUT);

  it('default export of a declared token taken as multi', () => {
    const stub = [
      'export declare function defineBuilderConfig<T>(config: T): T;',
      'export declare function declareContainerTokens<T>(container: unknown): T;',
      '',
    ].join('\n');
    const [error, ...others] = errorsOfFiles({
      'node_modules/@djodjonx/neosyringe/index.d.ts': stub,
      'src/clock.ts': CLOCK,
      'src/container.ts': [
        "import { declareContainerTokens, defineBuilderConfig } from '@djodjonx/neosyringe';",
        "import Clock from './clock.js';",
        'class Uses { constructor(public clock: Clock) {} }',
        'const legacy = declareContainerTokens<{ Clock: Clock }>({});',
        "export const app = defineBuilderConfig({ name: 'App', useContainer: legacy, injections: [{ token: Clock, multi: true }, { token: Uses }] });",
        '',
      ].join('\n'),
    });
    expect(others).toEqual([]);
    expect(error?.message).toContain("take 'Clock' out of declareContainerTokens before you register a single provider.");
    expect(error?.message).not.toContain("'default'");
  }, TIMEOUT);

  it('graph names', () => {
    const messagesOfGraph = (files: Record<string, string>): string[] =>
      new GraphValidator().validateAll(analyzerOf(files).extract()).errors.map((error) => error.message).sort();

    expect(
      messagesOfGraph({
        'src/bar.ts': BAR,
        'src/clock.ts': CLOCK,
        'src/foo.ts':
          "import { Bar } from './bar.js';\nimport Clock from './clock.js';\nexport default class Foo { constructor(public bar: Bar, public clock: Clock) {} }\n",
        'src/container.ts': container('', '{ token: Foo }', "import Foo from './foo.js';"),
      }),
    ).toEqual([
      "Missing injection: 'Bar' required by 'Foo' is not registered.",
      // The graph holds no declaration of a dependency nothing registers: it keeps the name of the token.
      "Missing injection: 'default' required by 'Foo' is not registered.",
    ]);

    const cycleAndMulti = messagesOfGraph({
      'src/clock.ts': CLOCK,
      'src/first.ts': "import type { Second } from './second.js';\nexport default class First { constructor(public s: Second) {} }\n",
      'src/second.ts': "import First from './first.js';\nexport class Second { constructor(public f: First) {} }\n",
      'src/foo.ts': "import Clock from './clock.js';\nexport default class Foo { constructor(public clock: Clock) {} }\n",
      'src/container.ts': container(
        '',
        '{ token: First }, { token: Second }, { token: Clock, multi: true }, { token: Foo }',
        "import First from './first.js';\nimport { Second } from './second.js';\nimport Clock from './clock.js';\nimport Foo from './foo.js';",
      ),
    });
    expect(
      messagesOfGraph({
        'src/bar.ts': BAR,
        'src/foo.ts': "import { Bar } from './bar.js';\nexport default class Foo { constructor(public bar: Bar) {} }\n",
        'src/container.ts': container('', '{ token: Foo, multi: true }', "import Foo from './foo.js';"),
      }),
    ).toEqual(["Missing injection: 'Bar' required by multi-registration 'Foo' is not registered."]);
    expect(cycleAndMulti).toContain('Circular dependency detected: First -> Second -> First');
    expect(cycleAndMulti.filter((message) => message.startsWith("Constructor parameter 'clock' of 'Foo' takes 'Clock',"))).toHaveLength(1);
  }, TIMEOUT);
});

describe('the fix of each reason', () => {
  it('Fix lines', () => {
    const property =
      'Register a property token for the parameter with a factory that returns the value, not useValue: ' +
      "{ token: useProperty(Class, 'parameter'), useFactory: true, dependencies: [], provider: () => value }.";
    const object =
      'Declare an interface for the type of the parameter, type the parameter with it and register it with useInterface<T>(). ' +
      'For an array, do so for the element: register it with multi: true and give the class a factory whose dependencies hold { all: ... }.';
    expect(fixHintOf({ code: 'NEO_MISSING_PROVIDER', reason: reasonOf('primitive') })).toBe(property);
    expect(fixHintOf({ code: 'NEO_TOKEN_UNSUPPORTED', reason: reasonOf('primitive') })).toBe(property);
    expect(fixHintOf({ code: 'NEO_MISSING_PROVIDER', reason: reasonOf('object-literal') })).toBe(object);
    expect(fixHintOf({ code: 'NEO_TOKEN_UNSUPPORTED', reason: reasonOf('object-literal') })).toBe(object);
    expect(fixHintOf({ code: 'NEO_MISSING_PROVIDER', reason: reasonOf('array') })).toBe(
      'Register each element with multi: true, then register the class under the same token with a factory ' +
        '(useFactory: true) whose dependencies hold { all: ... }.',
    );
  });
});
