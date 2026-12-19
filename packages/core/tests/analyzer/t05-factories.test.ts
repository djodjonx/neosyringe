import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import * as ts from 'typescript';
import { hasText, sameFile, textAt } from '../helpers/tsPath';
import { Analyzer } from '../../src/analyzer/Analyzer';
import { GraphValidator } from '../../src/generator/GraphValidator';
import type { AnalysisError, DependencyGraph } from '../../src/analyzer/types';
import { analysisContext } from '../helpers/analysisContext';
import { spanTextOf, tracked } from '../helpers/spanText';

const ROOT = path.join(process.cwd(), 't05-virtual');
const MISSING_FILE = path.join(ROOT, 'missing.ts');
const CYCLE_FILE = path.join(ROOT, 'cycle.ts');
const REQUIRED_FILE = path.join(ROOT, 'required.ts');
const ASYNC_FILE = path.join(ROOT, 'async.ts');
const RETURN_FILE = path.join(ROOT, 'return.ts');
const CAPTURED_FILE = path.join(ROOT, 'captured.ts');
const BAD_ENTRY_FILE = path.join(ROOT, 'bad-entry.ts');
const FACTORY_TYPED_FILE = path.join(ROOT, 'factory-typed.ts');
const REFERENCED_FILE = path.join(ROOT, 'referenced.ts');
const SELF_FILE = path.join(ROOT, 'self.ts');
const UNDECLARED_FILE = path.join(ROOT, 'undeclared.ts');
const PLAIN_ALL_FILE = path.join(ROOT, 'plain-all.ts');
const ABSENT_ALL_FILE = path.join(ROOT, 'absent-all.ts');
const ALL_ENTRY_FILE = path.join(ROOT, 'all-entry.ts');
const MANY_FILE = path.join(ROOT, 'many.ts');
const NESTED_FILE = path.join(ROOT, 'nested.ts');
const SILENT_FILE = path.join(ROOT, 'silent.ts');

const UNDECLARED_CODE = 'NEO_UNDECLARED_FACTORY_DEP';

/** One container of classes `A`, `B`, `C` and the factory registrations `injections`, in the strict-mode stub. */
function undeclaredSource(name: string, injections: string, extra = ''): string {
  return `
    ${STUB}
    class A {}
    class B {}
    class C {}
    ${extra}
    export const box = defineBuilderConfig({
      name: '${name}',
      injections: [
        { token: A },
        { token: B },
        { token: C },
        ${injections}
      ],
    });
  `;
}

function factory(token: string, dependencies: string, provider: string): string {
  return `{ token: ${token}, useFactory: true, dependencies: ${dependencies}, provider: ${provider} },`;
}

const STUB = `
  import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
  function defineBuilderConfig(config: any) { return config; }
  function useInterface<T>(): any { return null; }
`;

const files = new Map<string, string>([
  [MISSING_FILE, `
    ${STUB}
    class Missing {}
    interface WidgetFactory { id: number }
    export const missingContainer = defineBuilderConfig({
      name: 'MissingFactory',
      injections: [
        {
          token: useInterface<WidgetFactory>(),
          useFactory: true,
          dependencies: [Missing],
          provider: () => ({ id: 1 }),
        },
      ],
    });
  `],
  [CYCLE_FILE, `
    ${STUB}
    interface A { id: number }
    interface B { id: number }
    const tokenA = useInterface<A>();
    const tokenB = useInterface<B>();
    export const cycleContainer = defineBuilderConfig({
      name: 'CycleFactories',
      injections: [
        { token: tokenA, useFactory: true, dependencies: [tokenB], provider: () => ({ id: 1 }) },
        { token: tokenB, useFactory: true, dependencies: [tokenA], provider: () => ({ id: 2 }) },
      ],
    });
  `],
  [REQUIRED_FILE, `
    ${STUB}
    interface OpaqueFactory { id: number }
    export const opaqueContainer = defineBuilderConfig({
      name: 'OpaqueCase',
      injections: [
        {
          token: useInterface<OpaqueFactory>(),
          useFactory: true,
          provider: () => ({ id: 1 }),
        },
      ],
    });
  `],
  [ASYNC_FILE, `
    ${STUB}
    interface AsyncPort { id: number }
    interface TransientPort { id: number }
    export const asyncContainer = defineBuilderConfig({
      name: 'PromiseFactories',
      injections: [
        {
          token: useInterface<AsyncPort>(),
          useFactory: true,
          dependencies: [],
          provider: () => Promise.resolve({ id: 1 }),
        },
        {
          token: useInterface<TransientPort>(),
          useFactory: true,
          dependencies: [],
          lifecycle: 'transient',
          provider: () => Promise.resolve({ id: 2 }),
        },
      ],
    });
  `],
  [RETURN_FILE, `
    ${STUB}
    interface BadPort { id: number }
    interface GoodPort { id: number }
    export const returnContainer = defineBuilderConfig({
      name: 'ReturnTypes',
      injections: [
        {
          token: useInterface<BadPort>(),
          useFactory: true,
          dependencies: [],
          provider: () => ({ name: 'no' }),
        },
        {
          token: useInterface<GoodPort>(),
          useFactory: true,
          dependencies: [],
          provider: (): PromiseLike<GoodPort> => Promise.resolve({ id: 1 }),
        },
      ],
    });
  `],
  [CAPTURED_FILE, `
    ${STUB}
    class OtherSvc {}
    const other = defineBuilderConfig({
      name: 'OtherBox',
      injections: [{ token: OtherSvc }],
    });
    interface CapturedHost { id: number }
    interface HiddenHost { id: number }
    export const capturedContainer = defineBuilderConfig({
      name: 'CapturedCase',
      injections: [
        {
          token: useInterface<CapturedHost>(),
          useFactory: true,
          dependencies: [],
          provider: (ctx) => {
            other.resolve(OtherSvc);
            return { id: ctx ? 1 : 0 };
          },
        },
        {
          token: useInterface<HiddenHost>(),
          useFactory: true,
          dependencies: [],
          provider: (ctx) => {
            const forward = (api: { resolve: (token: unknown) => unknown }) => api.resolve(ctx);
            return { id: forward.length };
          },
        },
      ],
    });
  `],
  [BAD_ENTRY_FILE, `
    ${STUB}
    interface BadEntry { id: number }
    export const badEntryContainer = defineBuilderConfig({
      name: 'BadEntry',
      injections: [
        {
          token: useInterface<BadEntry>(),
          useFactory: true,
          dependencies: [{}],
          provider: () => ({ id: 1 }),
        },
      ],
    });
  `],
  [FACTORY_TYPED_FILE, `
    ${STUB}
    type Factory<T> = (context: { resolve(token: unknown): unknown }) => T | PromiseLike<T>;
    interface FactoryDb { id: number }
    const makeDb: Factory<FactoryDb> = () => ({ id: 1 });
    export const factoryTypedContainer = defineBuilderConfig({
      name: 'FactoryTyped',
      injections: [
        {
          token: useInterface<FactoryDb>(),
          useFactory: true,
          dependencies: [],
          provider: makeDb,
        },
      ],
    });
  `],
  [REFERENCED_FILE, `
    ${STUB}
    interface DeclaredPort { id: number }
    interface ConstPort { id: number }
    async function loadDeclared(): Promise<DeclaredPort> {
      return { id: 1 };
    }
    const loadConst: () => Promise<ConstPort> = () => Promise.resolve({ id: 2 });
    export const referencedContainer = defineBuilderConfig({
      name: 'ReferencedAsync',
      injections: [
        {
          token: useInterface<DeclaredPort>(),
          useFactory: true,
          dependencies: [],
          lifecycle: 'transient',
          provider: loadDeclared,
        },
        {
          token: useInterface<ConstPort>(),
          useFactory: true,
          dependencies: [],
          lifecycle: 'transient',
          provider: loadConst,
        },
      ],
    });
  `],
  [SELF_FILE, `
    ${STUB}
    interface SelfPort { id: number }
    class SelfSvc {}
    export const selfBox = defineBuilderConfig({
      name: 'SelfCapture',
      injections: [
        { token: SelfSvc },
        {
          token: useInterface<SelfPort>(),
          useFactory: true,
          dependencies: [],
          provider: () => {
            selfBox.resolve(SelfSvc);
            return { id: 1 };
          },
        },
      ],
    });
  `],
  [UNDECLARED_FILE, undeclaredSource('UndeclaredResolve', `
    ${factory('Empty', '[]', '(ctx) => { ctx.resolve(A); return {}; }')}
    ${factory('Listed', '[B]', '(ctx) => { ctx.resolve(A); return {}; }')}
  `, 'class Empty {} class Listed {}')],
  [PLAIN_ALL_FILE, undeclaredSource('PlainAll', `
    ${factory('Plain', '[A]', '(ctx) => { ctx.resolveAll(A); return {}; }')}
  `, 'class Plain {}')],
  [ABSENT_ALL_FILE, undeclaredSource('AbsentAll', `
    ${factory('Absent', '[]', '(ctx) => { ctx.resolveAll(A); return {}; }')}
  `, 'class Absent {}')],
  [ALL_ENTRY_FILE, undeclaredSource('AllEntry', `
    ${factory('Wide', '[{ all: A }]', '(ctx) => { ctx.resolve(A); ctx.resolveAll(A); return {}; }')}
    ${factory('Narrow', '[A]', '(ctx) => { ctx.resolve(A); return {}; }')}
    ${factory('Control', '[]', '(ctx) => { ctx.resolve(C); return {}; }')}
  `, 'class Wide {} class Narrow {} class Control {}')],
  [MANY_FILE, undeclaredSource('ManyResolve', `
    ${factory('Mixed', '[A]', '(ctx) => { ctx.resolveMany([A, C]); return {}; }')}
    ${factory('Nothing', '[]', '(ctx) => { ctx.resolveMany([]); return {}; }')}
    ${factory('Dynamic', '[]', '(ctx) => { const list = [C]; ctx.resolveMany(list); return {}; }')}
  `, 'class Mixed {} class Nothing {} class Dynamic {}')],
  [NESTED_FILE, undeclaredSource('NestedResolve', `
    ${factory('Inner', '[]', '(ctx) => { [1].map(() => ctx.resolve(A)); return {}; }')}
    ${factory('Twice', '[]', '(ctx) => { ctx.resolve(A); ctx.resolve(C); return {}; }')}
  `, 'class Inner {} class Twice {}')],
  [SILENT_FILE, undeclaredSource('SilentForms', `
    ${factory('Shadow', '[]', '(ctx) => { [1].map((ctx: any) => ctx.resolve(C)); return {}; }')}
    ${factory('Helper', '[]', '(ctx) => { reach(ctx); return {}; }')}
    ${factory('Destructured', '[]', '({ resolve }: any) => { resolve(C); return {}; }')}
    ${factory('Alias', '[]', '(ctx) => { const other = ctx; other.resolve(C); return {}; }')}
    ${factory('Reference', '[]', 'reference')}
    ${factory('Unreadable', '[]', '(ctx) => { ctx.resolve(tokens[0]); return {}; }')}
    ${factory('Control', '[]', '(ctx) => { ctx.resolve(C); return {}; }')}
  `, `class Shadow {} class Helper {} class Destructured {} class Alias {} class Reference {} class Unreadable {} class Control {}
    const tokens: unknown[] = [C];
    function reach(context: any): unknown { return context.resolve(C); }
    function reference(context: any): unknown { context.resolve(C); return {}; }`)],
]);

function createProgram(sources: Map<string, string>): ts.Program {
  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2020,
    module: ts.ModuleKind.ESNext,
    strict: true,
    noImplicitAny: false,
  };
  const host = ts.createCompilerHost(options);
  const originalGetSourceFile = host.getSourceFile.bind(host);
  const originalFileExists = host.fileExists.bind(host);
  host.getSourceFile = (fileName, languageVersion) => {
    const text = textAt(sources, fileName);
    if (text !== undefined) return ts.createSourceFile(fileName, text, languageVersion, true);
    return originalGetSourceFile(fileName, languageVersion);
  };
  host.fileExists = (fileName) => hasText(sources, fileName) || originalFileExists(fileName);
  return tracked(ts.createProgram([...sources.keys()], options, host));
}

function byCode(errors: readonly AnalysisError[], code: string): AnalysisError | undefined {
  return errors.find((error) => error.code === code);
}

function graphNamed(analyzer: Analyzer, name: string): DependencyGraph {
  const graph = analyzer.extractAll().find((item) => item.containerId === name);
  if (!graph) throw new Error(`missing graph ${name}`);
  return graph;
}

describe('T05 factories', () => {
  let program: ts.Program;
  let analyzer: Analyzer;

  beforeAll(() => {
    program = createProgram(files);
    analyzer = new Analyzer(program, analysisContext());
  });

  it('missing factory dep is NEO_MISSING_PROVIDER', () => {
    const modular = byCode(analyzer.extractForFile(MISSING_FILE).errors, 'NEO_MISSING_PROVIDER');
    expect(modular?.code).toBe('NEO_MISSING_PROVIDER');
    expect(modular?.message).toContain("'Missing'");
    expect(modular?.message).toContain('WidgetFactory');

    const legacy = new GraphValidator().validateAll(graphNamed(analyzer, 'MissingFactory'));
    const graphError = legacy.errors.find((error) => error.code === 'NEO_MISSING_PROVIDER');
    expect(graphError?.code).toBe('NEO_MISSING_PROVIDER');
    expect(graphError?.message).toContain("'Missing'");
    expect(graphError?.message).toContain('WidgetFactory');
  });

  it('factory cycle path is A -> B -> A', () => {
    const modular = byCode(analyzer.extractForFile(CYCLE_FILE).errors, 'NEO_CYCLE');
    expect(modular?.code).toBe('NEO_CYCLE');
    expect(modular?.message).toContain('A -> B -> A');

    const legacy = new GraphValidator().validateAll(graphNamed(analyzer, 'CycleFactories'));
    const graphError = legacy.errors.find((error) => error.code === 'NEO_CYCLE');
    expect(graphError?.code).toBe('NEO_CYCLE');
    expect(graphError?.message).toContain('A -> B -> A');
  });

  it('missing dependencies list', () => {
    const strictError = byCode(analyzer.extractForFile(REQUIRED_FILE).errors, 'NEO_FACTORY_DEPENDENCIES_REQUIRED');
    expect(strictError?.code).toBe('NEO_FACTORY_DEPENDENCIES_REQUIRED');
    expect(strictError?.severity).not.toBe('warning');
    expect(strictError?.message).toContain('OpaqueFactory');

    const compatible = new Analyzer(program, analysisContext({ validation: 'compatible' }));
    const result = compatible.extractForFile(REQUIRED_FILE);
    const warning = byCode(result.errors, 'NEO_FACTORY_DEPENDENCIES_REQUIRED');
    expect(warning?.severity).toBe('warning');
    expect(warning?.code).toBe('NEO_FACTORY_DEPENDENCIES_REQUIRED');
    expect(warning?.message).toContain('opaque');
    const config = [...result.configs.values()].find(
      (item) => sameFile(item.sourceFile.fileName, REQUIRED_FILE) && item.type === 'builder',
    );
    const service = [...(config?.localInjections.values() ?? [])].find((info) =>
      info.tokenText.includes('OpaqueFactory'),
    );
    expect(service?.definition.opaque).toBe(true);
  });

  it('promise return is async', () => {
    const result = analyzer.extractForFile(ASYNC_FILE);
    const config = [...result.configs.values()].find(
      (item) => sameFile(item.sourceFile.fileName, ASYNC_FILE) && item.type === 'builder',
    );
    const asyncPort = [...(config?.localInjections.values() ?? [])].find((info) =>
      info.tokenText.includes('AsyncPort'),
    );
    expect(asyncPort?.definition.isAsync).toBe(true);

    const transient = byCode(result.errors, 'NEO_ASYNC_TRANSIENT');
    expect(transient?.code).toBe('NEO_ASYNC_TRANSIENT');
    expect(transient?.message).toContain('TransientPort');
  });

  it('wrong return type', () => {
    const result = analyzer.extractForFile(RETURN_FILE);
    const mismatches = result.errors.filter((error) => error.type === 'type-mismatch');
    const bad = mismatches.find((error) => error.message.includes('BadPort'));
    expect(bad?.type).toBe('type-mismatch');
    expect(bad?.message).toContain('BadPort');
    expect(mismatches.some((error) => error.message.includes('GoodPort'))).toBe(false);
  });

  it('resolve on another captured container', () => {
    const escapes = analyzer.extractForFile(CAPTURED_FILE).errors.filter(
      (error) => error.code === 'NEO_UNDECLARED_FACTORY_DEP',
    );
    expect(escapes).toHaveLength(1);
    expect(escapes[0]?.code).toBe('NEO_UNDECLARED_FACTORY_DEP');
    expect(escapes[0]?.message).toContain('NEO_UNDECLARED_FACTORY_DEP');
    expect(escapes[0]?.message).toContain('CapturedHost');
    expect(escapes[0]?.message).not.toContain('HiddenHost');
  });

  it('bad dependencies entry is NEO_CONFIG_UNSUPPORTED', () => {
    const error = byCode(analyzer.extractForFile(BAD_ENTRY_FILE).errors, 'NEO_CONFIG_UNSUPPORTED');
    expect(error?.code).toBe('NEO_CONFIG_UNSUPPORTED');
    expect(error?.message).toContain('not a token or { all: token }');
    expect(error?.message).toContain('BadEntry');
  });

  it('factory typed provider accepts union return', () => {
    const result = analyzer.extractForFile(FACTORY_TYPED_FILE);
    const mismatches = result.errors.filter((error) => error.type === 'type-mismatch');
    const bad = mismatches.find((error) => error.message.includes('FactoryDb'));
    expect(bad?.message).toBeUndefined();
  });

  it('referenced promise function is async', () => {
    const result = analyzer.extractForFile(REFERENCED_FILE);
    const transients = result.errors.filter((error) => error.code === 'NEO_ASYNC_TRANSIENT');
    const messages = transients.map((error) => error.message).join('\n');
    expect(messages).toContain('DeclaredPort');
    expect(messages).toContain('ConstPort');
  });

  it('self capture is NEO_UNDECLARED_FACTORY_DEP', () => {
    const error = byCode(analyzer.extractForFile(SELF_FILE).errors, 'NEO_UNDECLARED_FACTORY_DEP');
    expect(error?.code).toBe('NEO_UNDECLARED_FACTORY_DEP');
    expect(error?.message).toContain('SelfPort');
    expect(error?.message).toContain('resolves a captured container instead of its context');
  });
  function undeclaredErrors(file: string, source: Analyzer = analyzer): AnalysisError[] {
    return source.extractForFile(file).errors.filter((error) => error.code === UNDECLARED_CODE);
  }

  it('undeclared resolve in an inline factory', () => {
    const result = analyzer.extractForFile(UNDECLARED_FILE);
    const errors = result.errors.filter((error) => error.code === UNDECLARED_CODE);
    expect(errors.map((error) => error.message)).toEqual([
      "NEO_UNDECLARED_FACTORY_DEP: factory 'Empty' resolves 'A', which is not in its dependencies.",
      "NEO_UNDECLARED_FACTORY_DEP: factory 'Listed' resolves 'A', which is not in its dependencies.",
    ]);
    expect(errors.map((error) => spanTextOf(error))).toEqual(['ctx.resolve(A)', 'ctx.resolve(A)']);
    expect(errors.map((error) => error.type)).toEqual(['unsupported', 'unsupported']);
    // The factory stays registered: the finding is reported beside it, it does not reject it.
    const config = [...result.configs.values()].find((item) => sameFile(item.sourceFile.fileName, UNDECLARED_FILE));
    const kept = [...(config?.localInjections.values() ?? [])].map((info) => info.tokenText);
    expect(kept).toEqual(expect.arrayContaining(['Empty', 'Listed']));
  });

  it('resolveAll on a plain entry', () => {
    const errors = undeclaredErrors(PLAIN_ALL_FILE);
    expect(errors.map((error) => error.message)).toEqual([
      "NEO_UNDECLARED_FACTORY_DEP: factory 'Plain' calls resolveAll on 'A', which dependencies lists without { all }.",
    ]);
    expect(errors.map((error) => spanTextOf(error))).toEqual(['ctx.resolveAll(A)']);
  });

  it('resolveAll on an absent token', () => {
    const errors = undeclaredErrors(ABSENT_ALL_FILE);
    expect(errors.map((error) => error.message)).toEqual([
      "NEO_UNDECLARED_FACTORY_DEP: factory 'Absent' resolves 'A', which is not in its dependencies.",
    ]);
    expect(errors.map((error) => spanTextOf(error))).toEqual(['ctx.resolveAll(A)']);
  });

  it('an all entry accepts resolve and resolveAll', () => {
    const errors = undeclaredErrors(ALL_ENTRY_FILE);
    // Only the control factory is refused: `{ all: A }` and `[A]` accept the calls they declare.
    expect(errors.map((error) => error.message)).toEqual([
      "NEO_UNDECLARED_FACTORY_DEP: factory 'Control' resolves 'C', which is not in its dependencies.",
    ]);
    expect(errors.map((error) => spanTextOf(error))).toEqual(['ctx.resolve(C)']);
  });

  it('resolveMany reports the undeclared element', () => {
    const errors = undeclaredErrors(MANY_FILE);
    // An empty list and a list the build cannot read report nothing.
    expect(errors.map((error) => error.message)).toEqual([
      "NEO_UNDECLARED_FACTORY_DEP: factory 'Mixed' resolves 'C', which is not in its dependencies.",
    ]);
    expect(errors.map((error) => spanTextOf(error))).toEqual(['C']);
  });

  it('nested calls and every finding', () => {
    const errors = undeclaredErrors(NESTED_FILE);
    expect(errors.map((error) => error.message)).toEqual([
      "NEO_UNDECLARED_FACTORY_DEP: factory 'Inner' resolves 'A', which is not in its dependencies.",
      "NEO_UNDECLARED_FACTORY_DEP: factory 'Twice' resolves 'A', which is not in its dependencies.",
      "NEO_UNDECLARED_FACTORY_DEP: factory 'Twice' resolves 'C', which is not in its dependencies.",
    ]);
    expect(errors.map((error) => spanTextOf(error))).toEqual(['ctx.resolve(A)', 'ctx.resolve(A)', 'ctx.resolve(C)']);
  });

  it('forms the build cannot see stay silent', () => {
    const errors = undeclaredErrors(SILENT_FILE);
    // A shadowing parameter, a helper, a destructured parameter, an alias, a provider that is not inline and a token the
    // build cannot read: nothing is reported. Only the control factory is.
    expect(errors.map((error) => error.message)).toEqual([
      "NEO_UNDECLARED_FACTORY_DEP: factory 'Control' resolves 'C', which is not in its dependencies.",
    ]);
    expect(errors.map((error) => spanTextOf(error))).toEqual(['ctx.resolve(C)']);
  });

  it('compatible reports nothing', () => {
    const compatible = new Analyzer(program, analysisContext({ validation: 'compatible' }));
    const files = [UNDECLARED_FILE, PLAIN_ALL_FILE, ABSENT_ALL_FILE, ALL_ENTRY_FILE, MANY_FILE, NESTED_FILE, SILENT_FILE];
    // Strict reports where compatible does not.
    expect(files.map((file) => undeclaredErrors(file).length)).toEqual([2, 1, 1, 1, 1, 3, 1]);
    expect(files.map((file) => undeclaredErrors(file, compatible).length)).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });
});
