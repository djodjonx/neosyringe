import { createRequire } from 'node:module';
import * as ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import { Analyzer } from '../../src/analyzer/index';
import type { AnalysisError } from '../../src/analyzer/types';
import { createClassicBinding } from '../../src/bindings/typescript-classic';
import { createNativeBinding, type NativeBinding } from '../../src/bindings/typescript-native';
import type { ProgramView } from '../../src/compiler';
import { removeProjects, writeProject } from '../helpers/unresolvedProject';

// #580: the `T` and the name of `useProperty<T>(Class, 'name')` fit the constructor parameter.

const opened: ProgramView[] = [];
afterEach(() => {
  for (const view of opened.splice(0)) view.close();
  removeProjects();
});

type Binding = Pick<NativeBinding, 'openView' | 'resolveProject'>;

/** Every error of `src/container.ts`, read with `binding`. */
function errorsOf(source: string, binding: Binding = createClassicBinding(ts)): { root: string; errors: AnalysisError[] } {
  const root = writeProject({ 'src/container.ts': source });
  const view = binding.openView(binding.resolveProject({ cwd: root }));
  opened.push(view);
  return { root, errors: new Analyzer(view, { root, validation: 'strict' }).extractAllErrors() };
}

const HEAD = [
  "import { defineBuilderConfig, useProperty } from '@djodjonx/neosyringe';",
  'declare const v: never;',
  '',
].join('\n');

/** One builder for each token, in one file: the errors of each builder, in the order of `tokens`. */
function refusals(declarations: string, tokens: readonly string[], binding?: Binding): string[][] {
  const head = `${HEAD}${declarations}\n`;
  const builders = tokens.map(
    (token, index) => `export const c${index} = defineBuilderConfig({ name: 'C${index}', injections: [{ token: ${token}, useValue: v }] });`,
  );
  const { errors } = errorsOf(`${head}${builders.join('\n')}\n`, binding);
  const first = head.split('\n').length - 1;
  return builders.map((_, index) => errors.filter((error) => error.line === first + index).map((error) => `${error.type}: ${error.message}`));
}

const misfit = (owner: string, param: string, token: string, declared: string, written = owner): string =>
  `type-mismatch: Type mismatch: useProperty<${token}>(${written}, '${param}') does not fit parameter '${param}' of '${owner}', `
  + `which is '${declared}'. Write useProperty<${declared}>(${written}, '${param}'), or give the parameter a type that accepts '${token}'.`;

const unknown = (owner: string, param: string, hint: string): string =>
  `type-mismatch: Type mismatch: '${owner}' has no constructor parameter '${param}'. ${hint}`;

const noParameter = (owner: string, param: string): string =>
  `type-mismatch: Type mismatch: '${owner}' has no constructor parameter '${param}': its constructor takes no parameter.`;

const PRICING = 'class Pricing { constructor(public rate: number, public max?: number) {} }';

/** Parameters whose type holds `V` in a shape no type argument of the source writes. */
const INFERRED = [
  'declare function record<T>(value: T): Record<string, T>;',
  'declare function getter<T>(value: T): { get(): T };',
  'declare function maker<T>(value: T): new () => T;',
  'class Shape<V> {',
  '  constructor(public one: V, public key: string, public f = () => one, public o = { x: one }, public t: { x: typeof one },',
  '    public l = [{ x: one }], public g = (x: typeof one) => 1, public n = { a: { b: () => ({ c: one }) } }, public i = { [key]: one },',
  '    public r = record(one), public w = getter(one), public c = maker(one), public h = function () { return one; },',
  '    public m = { get() { return one; } }, public id: <T>(x: T) => T) {}',
  '}',
  'class Passing<Q> extends Shape<Q[]> {}',
  'class IntShape extends Shape<number> {}',
].join('\n');

const INFERRED_OPEN = [
  "useProperty<() => string>(Shape, 'f')",
  "useProperty<{ x: string }>(Shape, 'o')",
  "useProperty<{ x: string }>(Shape, 't')",
  "useProperty<{ x: string }[]>(Shape, 'l')",
  "useProperty<(x: string) => number>(Shape, 'g')",
  "useProperty<{ a: { b: () => { c: string } } }>(Shape, 'n')",
  "useProperty<Record<string, string>>(Shape, 'i')",
  "useProperty<Record<string, string>>(Shape, 'r')",
  "useProperty<{ get(): string }>(Shape, 'w')",
  "useProperty<new () => string>(Shape, 'c')",
  "useProperty<() => string>(Shape, 'h')",
  "useProperty<{ get(): string }>(Shape, 'm')",
  "useProperty<{ x: string[] }>(Passing, 'o')",
  "useProperty<() => string[]>(Passing, 'f')",
  "useProperty<Record<string, string[]>>(Passing, 'i')",
];

describe('a property token fits the constructor parameter it names', () => {
  it('the error names class, parameter, types, fix', () => {
    const registration = "{ token: useProperty<string>(Pricing, 'rate'), useValue: '0.2' }";
    const source = `${HEAD}${PRICING}\nexport const app = defineBuilderConfig({ name: 'App', injections: [${registration}] });\n`;

    const { errors } = errorsOf(source);

    expect(errors.map((error) => [error.type, error.message, source.slice(error.origin.start, error.origin.start + error.origin.length)])).toEqual([
      [
        'type-mismatch',
        "Type mismatch: useProperty<string>(Pricing, 'rate') does not fit parameter 'rate' of 'Pricing', which is 'number'. "
          + "Write useProperty<number>(Pricing, 'rate'), or give the parameter a type that accepts 'string'.",
        registration,
      ],
    ]);
  }, 60_000);

  it('an unknown name is refused with a hint', () => {
    expect(
      refusals(PRICING, [
        "useProperty<number>(Pricing, 'maxx')",
        "useProperty<number>(Pricing, 'zzzzzz')",
        "useProperty(Pricing, 'raet')",
        "useProperty(Pricing, 'rate')",
      ]),
    ).toEqual([
      [unknown('Pricing', 'maxx', "Did you mean 'max'?")],
      [unknown('Pricing', 'zzzzzz', 'Use one of its parameters: rate, max.')],
      [unknown('Pricing', 'raet', "Did you mean 'rate'?")],
      [],
    ]);
  }, 60_000);

  it('no constructor, no parameter', () => {
    const declarations = 'class Empty {}\nclass Child extends Empty {}';

    expect(refusals(declarations, ["useProperty<number>(Empty, 'x')", "useProperty(Child, 'x')"])).toEqual([
      [noParameter('Empty', 'x')],
      [noParameter('Child', 'x')],
    ]);
  }, 60_000);

  it('unannotated and rest are names, a typo is not', () => {
    const declarations = 'class Loose { constructor(public loose, ...rest: number[]) {} }';
    const source = [
      `${HEAD}${declarations}`,
      "const loose = useProperty<number>(Loose, 'loose');",
      "const rest = useProperty<string>(Loose, 'rest');",
      "export const app = defineBuilderConfig({ name: 'App', injections: [{ token: Loose }, { token: loose, useValue: v }, { token: rest, useValue: v }] });",
      '',
    ].join('\n');

    const { errors } = errorsOf(source);

    expect(errors.map((error) => [error.code, error.message])).toEqual([['NEO_CONFIG_UNSUPPORTED', "Constructor 'Loose' parameter 'rest' is a rest parameter"]]);
    expect(refusals(declarations, ["useProperty<number>(Loose, 'lose')"])).toEqual([[unknown('Loose', 'lose', "Did you mean 'loose'?")]]);
  }, 60_000);

  it('wider is accepted, a narrower union is not', () => {
    const declarations = [
      'interface Base { id: string }',
      'interface Derived extends Base { extra: number }',
      "class Wide { constructor(public u: string | number, public k: unknown, public a: any, public base: Base, public lit: 'a' | 'b') {} }",
    ].join('\n');

    expect(
      refusals(declarations, [
        "useProperty<string>(Wide, 'u')",
        "useProperty<number>(Wide, 'k')",
        "useProperty<Date>(Wide, 'a')",
        "useProperty<Derived>(Wide, 'base')",
        "useProperty<'a'>(Wide, 'lit')",
        "useProperty<string>(Wide, 'lit')",
      ]),
    ).toEqual([[], [], [], [], [], [misfit('Wide', 'lit', 'string', '"a" | "b"')]]);
  }, 60_000);

  it('optional, default and T|undefined parameters, own and inherited', () => {
    const declarations = [
      'class Own { constructor(public rate: number, public u: number | undefined, public max?: number, public d = 1) {} }',
      'class Heir extends Own {}',
    ].join('\n');
    const accepted = ['Own', 'Heir'].flatMap((owner) => ['u', 'max', 'd'].map((param) => `useProperty<number | undefined>(${owner}, '${param}')`));

    expect(refusals(declarations, accepted)).toEqual(accepted.map(() => []));
    expect(
      refusals(declarations, [
        "useProperty<string | undefined>(Own, 'max')",
        "useProperty<string | undefined>(Heir, 'd')",
        "useProperty<number | undefined>(Heir, 'rate')",
      ]),
    ).toEqual([
      [misfit('Own', 'max', 'string | undefined', 'number')],
      [misfit('Heir', 'd', 'string | undefined', 'number')],
      [misfit('Heir', 'rate', 'number | undefined', 'number')],
    ]);
  }, 60_000);

  it('an inherited constructor is compared', () => {
    const declarations = [
      'class Root { constructor(public rate: number) {} }',
      'class Middle extends Root {}',
      'class Leaf extends Middle {}',
    ].join('\n');

    expect(
      refusals(declarations, ["useProperty<string>(Leaf, 'rate')", "useProperty<number>(Leaf, 'rate')", "useProperty<number>(Leaf, 'rat')"]),
    ).toEqual([[misfit('Leaf', 'rate', 'string', 'number')], [], [unknown('Leaf', 'rat', "Did you mean 'rate'?")]]);
  }, 60_000);

  it('generic types pass, a known one is compared', () => {
    const declarations = [
      'class Open<V> {',
      '  constructor(public one: V, public list: V[], public map: Record<string, V>, public shape: { x: V }, public take: (x: V) => void,',
      '    public css: `${V & string}px`, public copy = [one], public count: number = 0) {}',
      '}',
      'class Box<V> { constructor(public value: V) {} }',
      'class IntBox extends Box<number> {}',
      'class Passed<W> extends Box<W> {}',
      INFERRED,
      'type Nest<T> = { next: Nest<T[]> };',
      'class Deep { constructor(public nest: Nest<string>) {} }',
    ].join('\n');

    expect(
      refusals(declarations, [
        "useProperty<string>(Open, 'one')",
        "useProperty<string[]>(Open, 'list')",
        "useProperty<Record<string, string>>(Open, 'map')",
        "useProperty<{ x: string }>(Open, 'shape')",
        "useProperty<(x: string) => void>(Open, 'take')",
        "useProperty<string>(Open, 'css')",
        "useProperty<string[]>(Open, 'copy')",
        "useProperty<string>(Passed, 'value')",
        "useProperty<number>(IntBox, 'value')",
        "useProperty<string>(Open, 'count')",
        "useProperty<string>(Open, 'won')",
        "useProperty<string>(IntBox, 'value')",
        ...INFERRED_OPEN,
        "useProperty<{ x: string }>(IntShape, 'o')",
        "useProperty<string>(Shape, 'id')",
        "useProperty<number>(Deep, 'nest')",
      ]),
    ).toEqual([
      [], [], [], [], [], [], [], [], [],
      [misfit('Open', 'count', 'string', 'number')],
      [unknown('Open', 'won', "Did you mean 'one'?")],
      [misfit('IntBox', 'value', 'string', 'number')],
      ...INFERRED_OPEN.map(() => []),
      [misfit('IntShape', 'o', '{ x: string; }', '{ x: number; }')],
      [misfit('Shape', 'id', 'string', '<T>(x: T) => T')],
      [misfit('Deep', 'nest', 'number', 'Nest<string>')],
    ]);
  }, 60_000);

  it('a scope input that does not fit is refused', () => {
    const source = [
      `${HEAD}${PRICING}`,
      "const typo = useProperty<number>(Pricing, 'maxx');",
      "export const app = defineBuilderConfig({ name: 'App', scopeInputs: [useProperty<string>(Pricing, 'rate'), typo, useProperty<number>(Pricing, 'max')], injections: [] });",
      '',
    ].join('\n');

    const { errors } = errorsOf(source);

    expect(errors.map((error) => [`${error.type}: ${error.message}`, source.slice(error.origin.start, error.origin.start + error.origin.length)])).toEqual([
      [misfit('Pricing', 'rate', 'string', 'number'), "useProperty<string>(Pricing, 'rate')"],
      [unknown('Pricing', 'maxx', "Did you mean 'max'?"), 'typo'],
    ]);
  }, 60_000);

  it('a const alias is compared, Date is not', () => {
    const declarations = [
      PRICING,
      'const Al = Pricing;',
      'class Failure extends Error {}',
      'declare const Mixin: any;',
      'class Mixed extends Mixin(Pricing) {}',
    ].join('\n');

    expect(
      refusals(declarations, [
        "useProperty<string>(Al, 'rate')",
        "useProperty<number>(Date, 'value')",
        "useProperty<number>(Failure, 'message')",
        "useProperty<string>(Mixed, 'rate')",
      ]),
    ).toEqual([[misfit('Pricing', 'rate', 'string', 'number', 'Al')], [], [], []]);
  }, 60_000);

  it('the native binding refuses a misfit token', async () => {
    const [sync, ast, is, fs] = await Promise.all([
      import('typescript-native/sync'),
      import('typescript-native/ast'),
      import('typescript-native/ast/is'),
      import('typescript-native/fs'),
    ]);
    const { version } = createRequire(import.meta.url)('typescript-native/package.json') as { version: string };
    const native = createNativeBinding({ sync, ast, is, fs, version });
    try {
      const declarations = [
        PRICING,
        'class Heir extends Pricing {}',
        'class Box<V> { constructor(public list: V[]) {} }',
        'class IntBox extends Box<number> {}',
        'class Failure extends Error {}',
        'class Empty {}',
        INFERRED,
      ].join('\n');

      expect(
        refusals(
          declarations,
          [
            "useProperty<string>(Pricing, 'rate')",
            "useProperty<number | undefined>(Heir, 'max')",
            "useProperty<string>(Heir, 'max')",
            "useProperty<string[]>(Box, 'list')",
            "useProperty<string[]>(IntBox, 'list')",
            "useProperty<number>(Failure, 'message')",
            "useProperty<number>(Empty, 'x')",
            ...INFERRED_OPEN,
            "useProperty<{ x: string }>(IntShape, 'o')",
            "useProperty<string>(Shape, 'id')",
          ],
          native,
        ),
      ).toEqual([
        [misfit('Pricing', 'rate', 'string', 'number')],
        [],
        [misfit('Heir', 'max', 'string', 'number | undefined')],
        [],
        [misfit('IntBox', 'list', 'string[]', 'number[]')],
        [],
        [noParameter('Empty', 'x')],
        ...INFERRED_OPEN.map(() => []),
        [misfit('IntShape', 'o', '{ x: string; }', '{ x: number; }')],
        [misfit('Shape', 'id', 'string', '<T>(x: T) => T')],
      ]);
    } finally {
      for (const view of opened.splice(0)) view.close();
      native.close();
    }
  }, 120_000);
});
