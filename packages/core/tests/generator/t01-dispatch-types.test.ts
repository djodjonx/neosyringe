import { dirname } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { Analyzer } from '../../src/analyzer/Analyzer';
import { Generator } from '../../src/generator/Generator';
import { warmLibCache } from '../fastProgram';
import { named, programOf } from '../helpers/t00-contract';
import { checkStrict, formatDiagnostic, unsafeTypesMessage, type EmittedModule, type StrictInput } from '../helpers/t23-program';
import { analysisContext } from '../helpers/analysisContext';

/**
 * T01 types. The shared tables are typed: the output of the default emitter holds no unsafe type
 * (TYPES-SAFETY.md, "Méthodes générées") and compiles in a real strict Program, multi, parent and closed included.
 */

const STUB = `
  import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
  declare function defineBuilderConfig<T>(config: T): T;
  declare function useInterface<T>(): T;
`;

function source(options: string): string {
  return `
  ${STUB}
  interface T01Item { n: number }
  const item = useInterface<T01Item>();
  export class T01Inherited { n = 7; }
  export class T01Leaf { n = 1; }
  export class T01Consumer { constructor(readonly leaf: T01Leaf) {} }
  export const parent = defineBuilderConfig({ name: 'T01Parent', injections: [{ token: T01Inherited }] });
  export const box = defineBuilderConfig({
    name: 'T01Box',
    useContainer: parent,
    ${options}
    injections: [
      { token: item, multi: true, useFactory: true, dependencies: [], provider: () => ({ n: 1 }) },
      { token: item, multi: true, useValue: { n: 3 } },
      { token: T01Leaf },
      { token: T01Consumer },
    ],
  });
`;
}

const FACTORY_ROOT = `
  ${STUB}
  interface T01Item { n: number }
  const item = useInterface<T01Item>();
  interface T01Report { total: number }
  const report = useInterface<T01Report>();
  export const parent = defineBuilderConfig({ name: 'T01Parent', injections: [] });
  export const box = defineBuilderConfig({
    name: 'T01Box',
    optimization: { mode: 'closed', roots: [report, { all: item }] },
    injections: [
      { token: item, multi: true, useFactory: true, dependencies: [], provider: () => ({ n: 1 }) },
      { token: item, multi: true, useValue: { n: 3 } },
      { token: report, useFactory: true, dependencies: [{ all: item }], provider: () => ({ total: 2 }) },
    ],
  });
`;

const CONSUMER = [
  "import { box } from './box.out.ts';",
  "export async function consume(oneToken: { __brand: 'InterfaceToken'; __type: string }, allToken: { __brand: 'InterfaceToken'; __type: number }): Promise<void> {",
  '  const one: string = box.resolve<string>(oneToken);',
  '  const every: number[] = box.resolveAll<number>(allToken);',
  '  const scope = box.createScope();',
  '  await scope.destroy();',
  '  await box.destroy();',
  '  void one;',
  '  void every;',
  '}',
  '',
].join('\n');

interface Variant {
  name: string;
  options: string;
  /** The tables the default emitter declares for this variant. */
  tables: readonly string[];
}

const VARIANTS: readonly Variant[] = [
  { name: 'full open', options: '', tables: ['__neoDispatch', '__neoLists'] },
  { name: 'minimal open', options: "runtime: { profile: 'minimal' },", tables: ['__neoDispatch', '__neoLists'] },
  {
    name: 'full closed',
    options: "optimization: { mode: 'closed', roots: [T01Consumer, { all: item }] },",
    tables: ['__neoRoots', '__neoRootLists'],
  },
  {
    name: 'minimal closed',
    options: "runtime: { profile: 'minimal' }, optimization: { mode: 'closed', roots: [T01Consumer, { all: item }] },",
    tables: ['__neoRoots', '__neoRootLists'],
  },
];

/**
 * The output of `text` written with `linearMax`: no unsafe type and a strict Program that passes. With the tables
 * forced (`0`) it declares each of `tables`; with the linear cases forced (`Infinity`) it declares none.
 */
function expectStrict(name: string, text: string, tables: readonly string[], linearMax: number): void {
  const dir = '/virtual/t01-types';
  const userFile = `${name.replace(/ /g, '-')}.ts`;
  const userPath = `${dir}/${userFile}`;
  const graphs = new Analyzer(programOf(userPath, text), analysisContext()).extractAll();
  const render = (graph: string): string =>
    new Generator(named(graphs, graph), {
      directSymbolNames: false,
      outputDir: dirname(userPath),
      debugHelpers: true,
      testOverrides: false,
      dispatch: { linearMax },
    }).generate();
  const outputs: EmittedModule[] = [
    { file: 'box.out.ts', code: render('box') },
    { file: 'parent.out.ts', code: render('parent') },
  ];
  const box = outputs[0]?.code ?? '';
  for (const table of tables) {
    expect(box, `${name} declares ${table}`).toMatch(new RegExp(`private static ${table}\\b`));
  }
  if (linearMax === Infinity) expect(/private static __neo(Dispatch|Roots|Lists|RootLists)\b|__neo(Dispatch|Roots|Lists|RootLists)Table\(/.test(box), `${name} is linear`).toBe(false);
  for (const output of outputs) {
    expect(unsafeTypesMessage(output.code, output.file), `${name} ${output.file}`).toBe('');
  }
  const input: StrictInput = {
    dir,
    userSource: { file: userFile, text },
    outputs,
    consumer: { file: 'consumer.ts', code: CONSUMER },
    ambient: "declare const parent: typeof import('./parent.out.ts').parent;\n",
  };
  expect(checkStrict(input).map(formatDiagnostic), name).toEqual([]);
}

describe('T01 dispatch types', () => {
  beforeAll(() => {
    warmLibCache();
  });

  it('P16 the table output holds no unsafe type and passes a strict Program', () => {
    for (const variant of VARIANTS) expectStrict(variant.name, source(variant.options), variant.tables, 0);
  }, 120_000);

  it('P30 the linear output holds no unsafe type and passes a strict Program', () => {
    for (const variant of VARIANTS) expectStrict(`${variant.name} linear`, source(variant.options), [], Infinity);
    expectStrict('multi root and factory linear', FACTORY_ROOT, [], Infinity);
  }, 120_000);

  it('P19 a multi root also read by a factory passes a strict Program', () => {
    expectStrict('multi root and factory', FACTORY_ROOT, ['__neoRoots', '__neoRootLists', '__neoLists'], 0);
  }, 120_000);
});
