import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { Analyzer } from '../../src/analyzer';
import type { AnalysisError } from '../../src/analyzer/types';
import { createVirtualProgram } from '../helpers/createVirtualProgram';
import { captureRoot, memoryProgram } from '../helpers/memoryModules';
import { analysisContext } from '../helpers/analysisContext';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');

const FILE = 't25-config-shapes.ts';

function analyze(source: string): { errors: AnalysisError[]; configs: ReturnType<Analyzer['extractForFile']>['configs'] } {
  const program = createVirtualProgram(FILE, source);
  const sourceFile = program.getSourceFile(FILE);
  if (!sourceFile) throw new Error(`fichier absent: ${FILE}`);
  const result = new Analyzer(program, analysisContext()).extractForFile(sourceFile.fileName);
  return { errors: result.errors, configs: result.configs };
}

function unsupported(source: string): AnalysisError[] {
  return analyze(source).errors.filter((error) => error.code === 'NEO_CONFIG_UNSUPPORTED');
}

/** The two paths of the analyzer: `extractAllErrors()` and the errors of the graphs the build reads. */
function bothPaths(program: ts.Program): { all: AnalysisError[]; graph: AnalysisError[] } {
  const analyzer = new Analyzer(program, analysisContext());
  const onlyUnsupported = (errors: readonly AnalysisError[]): AnalysisError[] =>
    errors.filter((error) => error.code === 'NEO_CONFIG_UNSUPPORTED');
  return {
    all: onlyUnsupported(analyzer.extractAllErrors()),
    graph: onlyUnsupported(analyzer.extractAll().flatMap((graph) => graph.errors ?? [])),
  };
}

const PROVIDER_SENTENCE = 'NEO_CONFIG_UNSUPPORTED: provider must be a class name or a namespace member; ';

const LOGGERS = `
import { defineBuilderConfig, definePartialConfig, useInterface } from '@djodjonx/neosyringe';
interface ILogger { log(): string }
interface IMailer { send(): string }
class L1 implements ILogger { log(): string { return 'one'; } }
class L2 implements ILogger { log(): string { return 'two'; } }
class M1 implements IMailer { send(): string { return 'mail'; } }
declare const prod: boolean;
function pick(): typeof L1 { return L1; }
`;

function loggers(...providers: string[]): ReturnType<typeof bothPaths> {
  const tokens = ['ILogger', 'IMailer'];
  const injections = providers.map((provider, index) => `{ token: useInterface<${tokens[index]}>(), provider: ${provider} }`);
  return bothPaths(createVirtualProgram(FILE, `${LOGGERS}
    export const container = defineBuilderConfig({ name: 'A', injections: [${injections.join(', ')}] });
  `));
}

const CLASS = `
import { defineBuilderConfig, definePartialConfig, useInterface, type BuilderConfig } from '@djodjonx/neosyringe';
class Db { q(): number { return 1; } }
`;

describe('T25 config shapes the build cannot read', () => {
  it('T25-P1 injections variable is refused at injections', () => {
    const errors = unsupported(`
      ${CLASS}
      const injections = [{ token: Db }];
      export const container = defineBuilderConfig({ name: 'A', injections });
    `);

    expect(errors).toHaveLength(1);
    expect(errors[0]?.node.getText()).toBe('injections');
  });

  it('T25-P1 empty injections list passes', () => {
    const errors = unsupported(`
      ${CLASS}
      export const container = defineBuilderConfig({ name: 'A', injections: [] });
    `);

    expect(errors).toHaveLength(0);
  });

  it.each([
    {
      label: 'satisfies',
      source: `
        ${CLASS}
        export const container = defineBuilderConfig({ name: 'A', injections: [{ token: Db }] } satisfies BuilderConfig);
      `,
      argument: "{ name: 'A', injections: [{ token: Db }] } satisfies BuilderConfig",
    },
    {
      label: 'variable',
      source: `
        ${CLASS}
        const cfg = { name: 'A', injections: [{ token: Db }] };
        export const container = defineBuilderConfig(cfg);
      `,
      argument: 'cfg',
    },
    {
      label: 'as const',
      source: `
        ${CLASS}
        export const container = defineBuilderConfig({ name: 'A', injections: [{ token: Db }] } as const);
      `,
      argument: "{ name: 'A', injections: [{ token: Db }] } as const",
    },
  ])('T25-P2 config behind $label is refused at the argument', ({ source, argument }) => {
    const result = analyze(source);
    const errors = result.errors.filter((error) => error.code === 'NEO_CONFIG_UNSUPPORTED');
    const builders = [...result.configs.values()].filter((config) => config.type === 'builder');

    expect(errors).toHaveLength(1);
    expect(errors[0]?.node.getText()).toBe(argument);
    expect(builders).toHaveLength(1);
    expect(builders[0]?.localInjections.size).toBe(0);
  });

  it('T25-P2 inline literal passes', () => {
    const errors = unsupported(`
      ${CLASS}
      export const container = defineBuilderConfig({ name: 'A', injections: [{ token: Db }] });
    `);

    expect(errors).toHaveLength(0);
  });

  it.each([
    { label: 'spread', element: '...common', node: '...common' },
    { label: 'variable', element: 'extra', node: 'extra' },
    { label: 'conditional', element: 'flag ? { token: Db } : { token: Db }', node: 'flag ? { token: Db } : { token: Db }' },
    { label: 'satisfies', element: '{ token: Db } satisfies Reg', node: '{ token: Db } satisfies Reg' },
    { label: 'shorthand', element: '{ token }', node: 'token' },
    { label: 'quoted key', element: "{ 'token': Db }", node: "'token': Db" },
  ])('T25-P3 element $label is refused at the element', ({ label, element, node }) => {
    const errors = unsupported(`
      ${CLASS}
      type Reg = { token: typeof Db };
      const common = [{ token: Db }];
      const extra = { token: Db };
      const flag = true;
      const token = Db;
      export const container = defineBuilderConfig({
        name: 'A',
        injections: [${element}],
      });
    `);

    expect(errors).toHaveLength(1);
    expect(errors[0]?.node.getText()).toBe(node);
    if (label === 'spread') {
      expect(errors[0]?.message).toContain('definePartialConfig');
      expect(errors[0]?.message).toContain('extends');
    }
  });

  it('T25-P3 one inline element passes', () => {
    const errors = unsupported(`
      ${CLASS}
      export const container = defineBuilderConfig({ name: 'A', injections: [{ token: Db }] });
    `);

    expect(errors).toHaveLength(0);
  });

  it('T25-P5 lifecycle typed string is refused with the scalar remedy', () => {
    const errors = unsupported(`
      ${CLASS}
      declare const life: string;
      export const container = defineBuilderConfig({
        name: 'A',
        injections: [{ token: Db, lifecycle: life }],
      });
    `);

    expect(errors).toHaveLength(1);
    expect(errors[0]?.node.getText()).toBe('life');
    expect(errors[0]?.message).toBe("NEO_CONFIG_UNSUPPORTED: lifecycle must be a static 'singleton' or 'transient' literal.");
  });

  it('T25-P5 multi typed boolean is refused with the scalar remedy', () => {
    const errors = unsupported(`
      ${CLASS}
      interface Svc { n: number }
      class Impl implements Svc { n = 1 }
      declare const flag: boolean;
      export const container = defineBuilderConfig({
        name: 'A',
        injections: [{ token: useInterface<Svc>(), provider: Impl, multi: flag }],
      });
    `);

    expect(errors).toHaveLength(1);
    expect(errors[0]?.node.getText()).toBe('flag');
    expect(errors[0]?.message).toBe('NEO_CONFIG_UNSUPPORTED: multi must be a static true or false literal.');
  });

  it('T25-P8 partial from a variable is refused at its argument', () => {
    const errors = unsupported(`
      ${CLASS}
      const cfg = { injections: [{ token: Db }] };
      export const part = definePartialConfig(cfg);
      export const container = defineBuilderConfig({ name: 'A', extends: [part], injections: [] });
    `);
    const atArgument = errors.filter((error) => error.node.getText() === 'cfg');

    expect(atArgument).toHaveLength(1);
    expect(atArgument[0]?.code).toBe('NEO_CONFIG_UNSUPPORTED');
  });

  it('T25-P8 extends variable is refused', () => {
    const errors = unsupported(`
      ${CLASS}
      export const part = definePartialConfig({ injections: [{ token: Db }] });
      const parts = [part];
      export const container = defineBuilderConfig({ name: 'A', extends: parts, injections: [] });
    `);

    expect(errors).toHaveLength(1);
    expect(errors[0]?.node.getText()).toBe('parts');
  });

  it('T25-P8 extends spread is refused', () => {
    const errors = unsupported(`
      ${CLASS}
      export const part = definePartialConfig({ injections: [{ token: Db }] });
      const parts = [part];
      export const container = defineBuilderConfig({ name: 'A', extends: [...parts], injections: [] });
    `);

    expect(errors).toHaveLength(1);
    expect(errors[0]?.node.getText()).toBe('...parts');
    expect(errors[0]?.message).toContain('definePartialConfig');
    expect(errors[0]?.message).toContain('extends');
  });

  it('T25-P8 inline partial passes', () => {
    const errors = unsupported(`
      ${CLASS}
      export const part = definePartialConfig({ injections: [{ token: Db }] });
      export const container = defineBuilderConfig({ name: 'A', extends: [part], injections: [] });
    `);

    expect(errors).toHaveLength(0);
  });

  it('T25 ownership union const is read', () => {
    const result = analyze(`
      ${CLASS}
      const O: 'owned' | 'borrowed' = 'borrowed';
      export const container = defineBuilderConfig({
        name: 'A',
        injections: [{ token: Db, ownership: O }],
      });
    `);
    const errors = result.errors.filter((error) => error.code === 'NEO_CONFIG_UNSUPPORTED');
    const builders = [...result.configs.values()].filter((config) => config.type === 'builder');

    expect(errors).toHaveLength(0);
    expect(builders[0]?.localInjections.size).toBe(1);
  });

  it('T25 lifecycle annotated Lifecycle is transient', () => {
    const source = `
      import { defineBuilderConfig, type Lifecycle } from '@djodjonx/neosyringe';
      class Db { q(): number { return 1; } }
      const L: Lifecycle = 'transient';
      export const container = defineBuilderConfig({
        name: 'A',
        injections: [{ token: Db, lifecycle: L }],
      });
    `;
    const program = createVirtualProgram(FILE, source, {
      target: ts.ScriptTarget.ES2020,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      strict: true,
      skipLibCheck: true,
      baseUrl: REPO,
      paths: { '@djodjonx/neosyringe': ['packages/neosyringe/src/index.ts'] },
    });
    const sourceFile = program.getSourceFile(FILE);
    if (!sourceFile) throw new Error(`fichier absent: ${FILE}`);
    const result = new Analyzer(program, analysisContext()).extractForFile(sourceFile.fileName);
    const errors = result.errors.filter((error) => error.code === 'NEO_CONFIG_UNSUPPORTED');
    const builders = [...result.configs.values()].filter((config) => config.type === 'builder');
    const info = [...(builders[0]?.localInjections.values() ?? [])][0];

    expect(errors).toHaveLength(0);
    expect(info?.definition.lifecycle).toBe('transient');
  });

  it('T25 lifecycle template literal is transient', () => {
    const result = analyze(`
      ${CLASS}
      const life = \`transient\`;
      export const container = defineBuilderConfig({
        name: 'A',
        injections: [{ token: Db, lifecycle: life }],
      });
    `);
    const errors = result.errors.filter((error) => error.code === 'NEO_CONFIG_UNSUPPORTED');
    const builders = [...result.configs.values()].filter((config) => config.type === 'builder');
    const info = [...(builders[0]?.localInjections.values() ?? [])][0];

    expect(errors).toHaveLength(0);
    expect(info?.definition.lifecycle).toBe('transient');
  });

  it('T25 lifecycle string enum member is transient', () => {
    const result = analyze(`
      ${CLASS}
      enum Life { Transient = 'transient' }
      export const container = defineBuilderConfig({
        name: 'A',
        injections: [{ token: Db, lifecycle: Life.Transient }],
      });
    `);
    const errors = result.errors.filter((error) => error.code === 'NEO_CONFIG_UNSUPPORTED');
    const builders = [...result.configs.values()].filter((config) => config.type === 'builder');
    const info = [...(builders[0]?.localInjections.values() ?? [])][0];

    expect(errors).toHaveLength(0);
    expect(info?.definition.lifecycle).toBe('transient');
  });

  it('T25 scoped typed boolean is refused with the scalar remedy', () => {
    const errors = unsupported(`
      ${CLASS}
      declare const flag: boolean;
      export const container = defineBuilderConfig({
        name: 'A',
        injections: [{ token: Db, scoped: flag }],
      });
    `);

    expect(errors).toHaveLength(1);
    expect(errors[0]?.node.getText()).toBe('flag');
    expect(errors[0]?.message).toBe('NEO_CONFIG_UNSUPPORTED: scoped must be a static true or false literal.');
  });

  it('T25 useFactory typed boolean is refused with the scalar remedy', () => {
    const errors = unsupported(`
      ${CLASS}
      declare const flag: boolean;
      export const container = defineBuilderConfig({
        name: 'A',
        injections: [{ token: Db, useFactory: flag }],
      });
    `);

    expect(errors).toHaveLength(1);
    expect(errors[0]?.node.getText()).toBe('flag');
    expect(errors[0]?.message).toBe('NEO_CONFIG_UNSUPPORTED: useFactory must be a static true or false literal.');
  });

  it.each([
    { label: 'computed key', element: "{ ['token']: Db }", node: "['token']: Db" },
    { label: 'spread assignment', element: '{ ...base, token: Db }', node: '...base' },
  ])('T25 registration $label is refused', ({ element, node }) => {
    const errors = unsupported(`
      ${CLASS}
      const base = { lifecycle: 'transient' as const };
      export const container = defineBuilderConfig({
        name: 'A',
        injections: [${element}],
      });
    `);

    expect(errors).toHaveLength(1);
    expect(errors[0]?.node.getText()).toBe(node);
    expect(errors[0]?.message).toContain('key: value');
  });

  it('T25 partial injections variable names definePartialConfig', () => {
    const errors = unsupported(`
      ${CLASS}
      const injections = [{ token: Db }];
      export const part = definePartialConfig({ injections });
    `);

    expect(errors).toHaveLength(1);
    expect(errors[0]?.node.getText()).toBe('injections');
    expect(errors[0]?.message).toContain('definePartialConfig');
  });

  it('T25 partial element names definePartialConfig', () => {
    const errors = unsupported(`
      ${CLASS}
      const extra = { token: Db };
      export const part = definePartialConfig({ injections: [extra] });
    `);

    expect(errors).toHaveLength(1);
    expect(errors[0]?.node.getText()).toBe('extra');
    expect(errors[0]?.message).toContain('definePartialConfig');
  });

  it.each([
    {
      label: 'call',
      extra: 'function pick() { return part; }',
      element: 'pick()',
      node: 'pick()',
    },
    {
      label: 'conditional',
      extra: 'const flag = true;',
      element: 'flag ? part : part',
      node: 'flag ? part : part',
    },
  ])('T25 extends element $label is refused', ({ extra, element, node }) => {
    const result = analyze(`
      ${CLASS}
      export const part = definePartialConfig({ injections: [{ token: Db }] });
      ${extra}
      export const container = defineBuilderConfig({ name: 'A', extends: [${element}], injections: [] });
    `);
    const errors = result.errors.filter((error) => error.code === 'NEO_CONFIG_UNSUPPORTED');
    const partial = [...result.configs.values()].find((config) => config.type === 'partial');
    const builder = [...result.configs.values()].find((config) => config.type === 'builder');

    expect(errors).toHaveLength(1);
    expect(errors[0]?.node.getText()).toBe(node);
    expect(errors[0]?.message).toContain('definePartialConfig');
    expect(errors[0]?.message).toContain('extends');
    expect(partial?.localInjections.size).toBe(1);
    expect(builder?.localInjections.size).toBe(0);
    expect(builder?.extendsLinks ?? []).toHaveLength(0);
  });

  it('T25 extends inline partial with registrations is refused', () => {
    const call = 'definePartialConfig({ injections: [{ token: Db }] })';
    const result = analyze(`
      ${CLASS}
      export const container = defineBuilderConfig({ name: 'A', extends: [${call}], injections: [] });
    `);
    const errors = result.errors.filter((error) => error.code === 'NEO_CONFIG_UNSUPPORTED');

    expect(errors).toHaveLength(1);
    expect(errors[0]?.node.getText()).toBe(call);
    expect(errors[0]?.message).toBe(
      'NEO_CONFIG_UNSUPPORTED: a definePartialConfig(...) call inside extends of defineBuilderConfig is not read. Declare the partial in a const and list that const in extends.',
    );
  });

  it('T25 extends inline partial with empty injections is refused', () => {
    const call = 'definePartialConfig({ injections: [] })';
    const errors = unsupported(`
      ${CLASS}
      export const container = defineBuilderConfig({ name: 'A', extends: [${call}], injections: [{ token: Db }] });
    `);

    expect(errors).toHaveLength(1);
    expect(errors[0]?.node.getText()).toBe(call);
  });

  it('T25 partial extends inline partial names definePartialConfig', () => {
    const call = 'definePartialConfig({ injections: [{ token: Db }] })';
    const errors = unsupported(`
      ${CLASS}
      export const outer = definePartialConfig({ extends: [${call}], injections: [] });
    `);

    expect(errors).toHaveLength(1);
    expect(errors[0]?.node.getText()).toBe(call);
    expect(errors[0]?.message).toContain(
      'inside extends of definePartialConfig is not read',
    );
  });

  it('T25 extends inline partial through a renamed import is refused', () => {
    const call = 'dp({ injections: [{ token: Db }] })';
    const errors = unsupported(`
      import { defineBuilderConfig, definePartialConfig as dp } from '@djodjonx/neosyringe';
      class Db { q(): number { return 1; } }
      export const container = defineBuilderConfig({ name: 'A', extends: [${call}], injections: [] });
    `);

    expect(errors).toHaveLength(1);
    expect(errors[0]?.node.getText()).toBe(call);
    expect(errors[0]?.message).toContain('definePartialConfig(...) call inside extends');
  });

  it('T25 extends inline partial through a namespace import is refused', () => {
    const call = 'neo.definePartialConfig({ injections: [{ token: Db }] })';
    const errors = unsupported(`
      import * as neo from '@djodjonx/neosyringe';
      class Db { q(): number { return 1; } }
      export const container = neo.defineBuilderConfig({ name: 'A', extends: [${call}], injections: [] });
    `);

    expect(errors).toHaveLength(1);
    expect(errors[0]?.node.getText()).toBe(call);
    expect(errors[0]?.message).toContain('definePartialConfig(...) call inside extends');
  });

  it('T25 extends inline partial that a root needs is refused at the call', () => {
    const call = 'definePartialConfig({ injections: [{ token: Dep }] })';
    const errors = unsupported(`
      ${CLASS}
      class Dep { n = 1 }
      class Root { constructor(readonly dep: Dep) {} }
      export const container = defineBuilderConfig({
        name: 'A',
        extends: [${call}],
        injections: [{ token: Root }],
      });
    `);

    expect(errors).toHaveLength(1);
    expect(errors[0]?.node.getText()).toBe(call);
  });

  it('T25 extends inline partial next to a const partial keeps the const link', () => {
    const call = 'definePartialConfig({ injections: [{ token: Db }] })';
    const result = analyze(`
      ${CLASS}
      class Other { n = 1 }
      export const part = definePartialConfig({ injections: [{ token: Other }] });
      export const container = defineBuilderConfig({ name: 'A', extends: [part, ${call}], injections: [] });
    `);
    const errors = result.errors.filter((error) => error.code === 'NEO_CONFIG_UNSUPPORTED');
    const builder = [...result.configs.values()].find((config) => config.type === 'builder');

    expect(errors).toHaveLength(1);
    expect(errors[0]?.node.getText()).toBe(call);
    expect(builder?.extendsLinks ?? []).toHaveLength(1);
  });

  it.each([
    {
      label: 'spread',
      source: `
        ${CLASS}
        const base = { name: 'B' };
        export const container = defineBuilderConfig({ name: 'A', ...base, injections: [] });
      `,
      node: '...base',
      marker: 'defineBuilderConfig',
    },
    {
      label: 'quoted key',
      source: `
        ${CLASS}
        export const container = defineBuilderConfig({ name: 'A', 'injections': [{ token: Db }] });
      `,
      node: "'injections': [{ token: Db }]",
      marker: 'defineBuilderConfig',
    },
    {
      label: 'computed key',
      source: `
        ${CLASS}
        const key = 'injections';
        export const container = defineBuilderConfig({ name: 'A', [key]: [{ token: Db }] });
      `,
      node: '[key]: [{ token: Db }]',
      marker: 'defineBuilderConfig',
    },
    {
      label: 'partial spread',
      source: `
        ${CLASS}
        const base = { name: 'B' };
        export const part = definePartialConfig({ ...base, injections: [{ token: Db }] });
      `,
      node: '...base',
      marker: 'definePartialConfig',
    },
  ])('T25 configuration property $label is refused', ({ label, source, node, marker }) => {
    const result = analyze(source);
    const errors = result.errors.filter((error) => error.code === 'NEO_CONFIG_UNSUPPORTED');
    const configs = [...result.configs.values()];

    expect(errors).toHaveLength(1);
    expect(errors[0]?.node.getText()).toBe(node);
    expect(errors[0]?.message).toContain('a configuration property');
    expect(errors[0]?.message).toContain(marker);
    expect(errors[0]?.message).toContain('key: value');
    if (label === 'quoted key' || label === 'computed key') {
      expect(configs.every((config) => config.localInjections.size === 0)).toBe(true);
    }
  });

  it('T25 shorthand configuration property stays', () => {
    const errors = unsupported(`
      ${CLASS}
      const extra = 1;
      export const container = defineBuilderConfig({ name: 'A', extra, injections: [] });
    `);

    expect(errors).toHaveLength(0);
  });

  it('T25-P10 a conditional provider is refused at the provider on both paths', () => {
    const none = loggers('L1');
    const one = loggers('prod ? L1 : L2');
    const two = loggers('prod ? L1 : L2', 'prod ? M1 : M1');

    expect(none.all).toHaveLength(0);
    expect(none.graph).toHaveLength(0);
    for (const path of [one.all, one.graph]) {
      expect(path).toHaveLength(1);
      expect(path[0]?.type).toBe('unsupported');
      expect(path[0]?.node.getText()).toBe('prod ? L1 : L2');
      expect(path[0]?.context).toEqual({ reason: 'static-option' });
      expect(path[0]?.message).toBe(`${PROVIDER_SENTENCE}a conditional expression is not read.`);
    }
    expect(two.all.map((error) => error.node.getText())).toEqual(['prod ? L1 : L2', 'prod ? M1 : M1']);
    expect(two.graph.map((error) => error.node.getText())).toEqual(['prod ? L1 : L2', 'prod ? M1 : M1']);
  }, 30_000);

  it('T25-P10 each unreadable provider shape is refused at the provider', () => {
    const shapes = [
      { provider: '(L1)', what: 'a parenthesised expression' },
      { provider: 'L2 as any', what: 'an as cast' },
      { provider: 'L1!', what: 'a non-null assertion' },
    ];

    for (const { provider, what } of shapes) {
      const result = loggers(provider);
      for (const path of [result.all, result.graph]) {
        expect(path, provider).toHaveLength(1);
        expect(path[0]?.node.getText(), provider).toBe(provider);
        expect(path[0]?.message, provider).toBe(`${PROVIDER_SENTENCE}${what} is not read.`);
      }
    }
  }, 30_000);

  it('T25-P10 a call provider is refused by the missing symbol', () => {
    const result = loggers('pick()');

    for (const path of [result.all, result.graph]) {
      expect(path).toHaveLength(1);
      expect(path[0]?.node.getText()).toBe('pick()');
      expect(path[0]?.message).toBe(`${PROVIDER_SENTENCE}this expression is not read.`);
    }
  });

  it('T25-P10 a parenthesised arrow without useFactory is refused', () => {
    const result = loggers('(() => new L1())');

    for (const path of [result.all, result.graph]) {
      expect(path).toHaveLength(1);
      expect(path[0]?.node.getText()).toBe('(() => new L1())');
      expect(path[0]?.message).toBe(`${PROVIDER_SENTENCE}a parenthesised expression is not read.`);
    }
  });

  it('T25-P10 an arrow factory, a function-expression factory and an identifier factory with useFactory stay accepted', () => {
    const result = bothPaths(createVirtualProgram(FILE, `${LOGGERS}
      interface IClock { now(): number }
      const ready = (): IClock => ({ now: () => 1 });
      export const container = defineBuilderConfig({
        name: 'A',
        injections: [
          { token: useInterface<ILogger>(), provider: () => new L1() },
          { token: useInterface<IMailer>(), provider: function () { return new M1(); } },
          { token: useInterface<IClock>(), useFactory: true, provider: ready },
        ],
      });
    `));

    expect(result.all.map((error) => error.message)).toEqual([]);
    expect(result.graph.map((error) => error.message)).toEqual([]);
  });

  it('T25-P10 a conditional provider in a partial is refused in its file', () => {
    const partFile = captureRoot('part.ts');
    const appFile = captureRoot('app.ts');
    const files = new Map([
      [partFile, `import { definePartialConfig, useInterface } from '@djodjonx/neosyringe';
export interface ILogger { log(): string }
export class L1 implements ILogger { log(): string { return 'one'; } }
export class L2 implements ILogger { log(): string { return 'two'; } }
declare const prod: boolean;
export const shared = definePartialConfig({ injections: [{ token: useInterface<ILogger>(), provider: prod ? L1 : L2 }] });
`],
      [appFile, `import { defineBuilderConfig } from '@djodjonx/neosyringe';
import { shared } from './part';
export const first = defineBuilderConfig({ name: 'First', extends: [shared], injections: [] });
export const second = defineBuilderConfig({ name: 'Second', extends: [shared], injections: [] });
`],
    ]);
    const result = bothPaths(memoryProgram(files));

    expect(result.all.map((error) => error.node.getText())).toEqual(['prod ? L1 : L2']);
    expect(result.graph.map((error) => error.node.getText())).toEqual(['prod ? L1 : L2', 'prod ? L1 : L2']);
    for (const error of [...result.all, ...result.graph]) expect(error.sourceFile.fileName).toBe(partFile);
  });
});
