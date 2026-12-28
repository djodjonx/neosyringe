import { describe, expect, it } from 'vitest';
import { Analyzer } from '../../src/analyzer/index';
import { captureRoot, memoryProgram } from '../helpers/memoryModules';
import { spanTextOf } from '../helpers/spanText';

/** #582: a registration that names a class by a name imported as a type only is refused, at the registration. */

const root = captureRoot('type-only-class');

const MODULES: Record<string, string> = {
  'k.ts': `
    export interface IA { id: string }
    export class A implements IA { id = 'a'; constructor(readonly name?: string) {} }
    export class B extends A {}
    export class C implements IA { id = 'c' }
    export class D implements IA { id = 'd' }
    export class E implements IA { id = 'e' }
    export class F implements IA { id = 'f' }
  `,
  'd.ts': "export default class D { id = 'd' }",
  'named.ts': "export type { A } from './k';",
  'star.ts': "export type * from './k';",
  'held.ts': "import type { A } from './k';\nexport const T = A;",
  'val.ts': "import { A } from './k';\nexport const T = A;\nexport const O = { x: A, A };",
};

const HEAD = `
  import { defineBuilderConfig, definePartialConfig, useInterface, useProperty } from '@djodjonx/neosyringe';
`;
const PORT = 'interface IPort { id: string }\nconst port = useInterface<IPort>();\n';

/** What the analysis of `main` reports: the reason, the message and the text each error spans. */
function refusals(main: string): { reason: unknown; message: string; at: string }[] {
  const files = Object.entries({ ...MODULES, 'main.ts': HEAD + main }).map(([name, text]) => [`${root}/${name}`, text] as const);
  return new Analyzer(memoryProgram(new Map(files)), { root, validation: 'strict' })
    .extractAllErrors()
    .map((error) => ({ reason: error.context?.reason, message: error.message, at: spanTextOf(error) }));
}

/** The one refusal of the class named `name` at the registration `at`. */
function refused(name: string, at: string): ReturnType<typeof refusals> {
  return [{
    reason: 'type-only-class',
    message: `NEO_TOKEN_UNSUPPORTED: type-only-class '${name}' is imported as a type only, so this name holds no class at run time.`,
    at,
  }];
}

const box = (injections: string): string => `export const box = defineBuilderConfig({ injections: [${injections}] });`;

/** Each case: the lines before the container, the registration, and the name the message gives. */
function assertRefused(cases: Record<string, readonly [before: string, registration: string, name: string]>): void {
  for (const [label, [before, registration, name]] of Object.entries(cases)) {
    expect(refusals(`${before}\n${box(registration)}`), label).toEqual(refused(name, registration));
  }
}

const TYPE = "import type { A } from './k';";

/** A type-only import of a value in the middle of the way: a const stands before it. */
const MIDDLE: Record<string, readonly [before: string, name: string, read: string]> = {
  'const of a type-only const': ["import type { T } from './val';\nconst U = T;", 'T', 'U'],
  'const of a member of a type-only object': ["import type { O } from './val';\nconst P = O.x;", 'O.x', 'P'],
  'member of a const of a type-only object': ["import type { O } from './val';\nconst P = O;", 'P.x', 'P.x'],
  'shorthand of a const of a type-only object': ["import type { O } from './val';\nconst P = O;", 'P.A', 'P.A'],
};

/** `const c0 = A; const c1 = c0; …` up to `c20`: the longest way `resolveToInitializer` reads to the class. */
const LONGEST = `${TYPE}\n${Array.from({ length: 21 }, (_, at) => `const c${at} = ${at === 0 ? 'A' : `c${at - 1}`};`).join('\n')}`;

describe('a class imported as a type only', () => {
  it('A1 token', () => {
    assertRefused({
      builder: [TYPE, '{ token: A }', 'A'],
      'type specifier': ["import { type A } from './k';", '{ token: A }', 'A'],
      const: [`${TYPE}\nconst T = A;`, '{ token: T }', 'A'],
      'imported const': ["import { T } from './held';", '{ token: T }', 'A'],
      'object member': [`${TYPE}\nconst T = { x: A };`, '{ token: T.x }', 'A'],
      'shorthand member': [`${TYPE}\nconst T = { A };`, '{ token: T.A }', 'A'],
      'longest chain of consts': [LONGEST, '{ token: c20 }', 'A'],
      'useExisting token': [`${TYPE}\nimport { B } from './k';\n`, '{ token: A, useExisting: B }', 'A'],
      'factory token': [TYPE, "{ token: A, useFactory: true, dependencies: [], provider: () => ({ id: 'x' }) }", 'A'],
    });
    for (const [label, [before, name, read]] of Object.entries(MIDDLE)) {
      assertRefused({ [label]: [before, `{ token: ${read} }`, name] });
    }
    const registration = '{ token: A }';
    const partial = `${TYPE}\nconst part = definePartialConfig({ injections: [${registration}] });`;
    expect(refusals(`${partial}\nexport const box = defineBuilderConfig({ extends: [part], injections: [] });`), 'partial')
      .toEqual(refused('A', registration));
  });

  it('A2 provider', () => {
    const before = `${TYPE}\n${PORT}`;
    assertRefused({
      direct: [before, '{ token: port, provider: A }', 'A'],
      const: [`${before}const T = A;`, '{ token: port, provider: T }', 'A'],
      'shorthand member': [`${before}const T = { A };`, '{ token: port, provider: T.A }', 'A'],
      'longest chain of consts': [`${PORT}${LONGEST}`, '{ token: port, provider: c20 }', 'A'],
    });
    for (const [label, [middle, name, read]] of Object.entries(MIDDLE)) {
      assertRefused({ [label]: [`${PORT}${middle}`, `{ token: port, provider: ${read} }`, name] });
    }
  });

  it('A3 dependency', () => {
    const before = `${TYPE}\n${PORT}`;
    const factory = (entry: string): string => `{ token: port, useFactory: true, dependencies: [${entry}], provider: () => ({ id: 'x' }) }`;
    assertRefused({
      entry: [before, factory('A'), 'A'],
      all: [before, factory('{ all: A }'), 'A'],
      const: [`${before}const T = A;`, factory('T'), 'A'],
      'all const': [`${before}const T = A;`, factory('{ all: T }'), 'A'],
      'shorthand member': [`${before}const T = { A };`, factory('T.A'), 'A'],
    });
  });

  it('A4 other imports', () => {
    assertRefused({
      'default import': ["import type D from './d';", '{ token: D }', 'D'],
      namespace: ["import type * as ns from './k';", '{ token: ns.A }', 'ns.A'],
      'namespace const': ["import type * as ns from './k';\nconst T = ns;", '{ token: T.A }', 'T.A'],
      'export type': ["import { A } from './named';", '{ token: A }', 'A'],
      'export type *': ["import { A } from './star';", '{ token: A }', 'A'],
      'namespace of export type': ["import * as ns from './named';", '{ token: ns.A }', 'ns.A'],
    });
  });

  it('a cycle of consts ends: the analysis answers its own error', () => {
    const found = refusals(`const a: any = b.x;\nconst b: any = a.y;\n${PORT}${box('{ token: port, provider: a.z }')}`);

    expect(found.map((error) => error.message))
      .toEqual(['NEO_CONFIG_UNSUPPORTED: provider must be a class name or a namespace member; this expression is not read.']);
  });

  it('A7 accepted forms', () => {
    const head = `
      import type { A, IA } from './k';
      import type { C as TypeC, D as TypeD, F as TypeF } from './k';
      import { B, C, D, E, F } from './k';
      class Own { id = 'own' }
      class Use { constructor(readonly size: string, readonly name: string) {} }
      const T = D;
      const S = { E };
      const size = useProperty<TypeF['id']>(Use, 'size');
      const name = useProperty<string>(A, 'name');
      ${PORT}
      const other = useInterface<IA>();
    `;
    const refusedOne = '{ token: A, multi: true }';
    const accepted = [
      "{ token: other, useFactory: true, dependencies: [], provider: () => ({ id: 'x' }) }",
      "{ token: size, useValue: 's' }",
      "{ token: name, useValue: 'n' }",
      '{ token: Own }',
      '{ token: C }',
      '{ token: T }',
      '{ token: S.E }',
      '{ token: F }',
      '{ token: port, useExisting: TypeF }',
    ];
    expect(refusals(`${head}\n${box([...accepted, refusedOne].join(', '))}`)).toEqual(refused('A', refusedOne));
  });
});
