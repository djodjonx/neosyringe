import path from 'node:path';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { buildWithRolldown, buildWithWebpack, rolldownBuildErrors } from './helpers/bundler-builds';
import { openSingleFile } from './helpers/program-view';

/**
 * #552: a class named as a token both ways, `Foo` and `useInterface<Foo>()`, is one token in the built program.
 * Every case builds a program with the plugin and runs it.
 */

const HEADER = "import { defineBuilderConfig, definePartialConfig, useInterface, declareContainerTokens } from '@djodjonx/neosyringe';\n";

/** A read that answers the text of its error, so a refused token shows in the assertion. */
const ATTEMPT = `export function attempt(read: () => any): any {
  try { return read(); } catch (error) { return String(error); }
}
`;

type Program = Record<string, any>;

function execute(code: string): Program {
  const module = { exports: {} as Program };
  new Function('module', 'exports', 'require', code)(module, module.exports, createRequire(import.meta.url));
  return module.exports;
}

/** Builds `files` with the plugin and runs `app.ts`. Every file but `attempt.ts` gets the NeoSyringe import. */
async function bundle(files: Record<string, string>): Promise<{ code: string; app: Program }> {
  const written: Record<string, string> = { 'attempt.ts': ATTEMPT };
  for (const [name, text] of Object.entries(files)) written[name] = HEADER + "import { attempt } from './attempt';\n" + text;
  const { code } = await buildWithRolldown(written);
  return { code, app: execute(code) };
}

async function run(app: string, others: Record<string, string> = {}): Promise<Program> {
  return (await bundle({ 'app.ts': app, ...others })).app;
}

/** As {@link run}, with webpack. */
async function runWithWebpack(app: string): Promise<Program> {
  const files = { 'attempt.ts': ATTEMPT, 'app.ts': HEADER + "import { attempt } from './attempt';\n" + app };
  const { code } = await buildWithWebpack(files, {});
  return execute(code);
}

/** The names of a list of services, or the text of the error that stands for it. */
function namesOf(list: unknown): unknown {
  return Array.isArray(list) ? list.map((value: { name: string }) => value.name) : list;
}

describe('a class token in both spellings', () => {
  it('interface registration', async () => {
    const app = await run(`
      class Foo { readonly name = 'foo'; }
      class Bar { readonly name = 'bar'; }
      const c = defineBuilderConfig({
        injections: [
          { token: useInterface<Foo>(), provider: Foo },
          { token: useInterface<Bar>(), provider: Bar, lifecycle: 'transient' },
        ],
      });
      export const byInterface = attempt(() => c.resolve(useInterface<Foo>()));
      export const byClass = attempt(() => c.resolve(Foo));
      export const bars = attempt(() => [c.resolve(Bar), c.resolve(Bar)]);
    `);

    expect(app.byClass).toBe(app.byInterface);
    expect(app.bars.map((bar: { name: string }) => bar.name)).toEqual(['bar', 'bar']);
    expect(app.bars[0]).not.toBe(app.bars[1]);
  });

  it('class registration', async () => {
    const app = await run(`
      class Foo { readonly name = 'foo'; }
      class Bar { readonly name = 'bar'; }
      const c = defineBuilderConfig({
        injections: [{ token: Foo }, { token: Bar, lifecycle: 'transient' }],
      });
      export const byClass = attempt(() => c.resolve(Foo));
      export const byInterface = attempt(() => c.resolve(useInterface<Foo>()));
      export const bars = attempt(() => [c.resolve(useInterface<Bar>()), c.resolve(useInterface<Bar>())]);
    `);

    expect(app.byInterface).toBe(app.byClass);
    expect(app.bars.map((bar: { name: string }) => bar.name)).toEqual(['bar', 'bar']);
    expect(app.bars[0]).not.toBe(app.bars[1]);
  });

  it('many and all', async () => {
    const app = await run(`
      class Foo { readonly name = 'foo'; }
      class Bar { readonly name = 'bar'; }
      class Step { readonly name: string = 'step'; }
      class Last extends Step { override readonly name: string = 'last'; }
      class Task { readonly name: string = 'task'; }
      const c = defineBuilderConfig({
        injections: [
          { token: useInterface<Foo>(), provider: Foo },
          { token: Bar },
          { token: useInterface<Step>(), provider: Step, multi: true },
          { token: useInterface<Step>(), provider: Last, multi: true },
          { token: Task, provider: Task, multi: true },
        ],
      });
      export const many = attempt(() => c.resolveMany([Foo, useInterface<Foo>(), Bar, useInterface<Bar>()]));
      export const steps = attempt(() => c.resolveAll(Step));
      export const stepsByInterface = attempt(() => c.resolveAll(useInterface<Step>()));
      export const tasks = attempt(() => c.resolveAll(useInterface<Task>()));
      export const tasksByClass = attempt(() => c.resolveAll(Task));
    `);

    expect(app.many).toHaveLength(4);
    expect(app.many[0]).toBe(app.many[1]);
    expect(app.many[2]).toBe(app.many[3]);
    expect(app.steps.map((step: { name: string }) => step.name)).toEqual(['step', 'last']);
    expect(app.steps[0]).toBe(app.stepsByInterface[0]);
    expect(app.tasks.map((task: { name: string }) => task.name)).toEqual(['task']);
    expect(app.tasks[0]).toBe(app.tasksByClass[0]);
  });

  it('factory context', async () => {
    const app = await run(`
      class Dep { readonly name = 'dep'; }
      class Other { readonly name = 'other'; }
      class A { constructor(readonly value: unknown) {} }
      class B { constructor(readonly value: unknown) {} }
      class C { constructor(readonly value: unknown) {} }
      class D { constructor(readonly value: unknown) {} }
      const c = defineBuilderConfig({
        injections: [
          { token: useInterface<Dep>(), provider: Dep },
          { token: Other },
          { token: A, useFactory: true, dependencies: [Dep], provider: (k) => new A(attempt(() => k.resolve(Dep))) },
          { token: B, useFactory: true, dependencies: [useInterface<Dep>()], provider: (k) => new B(attempt(() => k.resolve(Dep))) },
          { token: C, useFactory: true, dependencies: [Other], provider: (k) => new C(attempt(() => k.resolve(useInterface<Other>()))) },
          { token: D, useFactory: true, dependencies: [useInterface<Other>()], provider: (k) => new D(attempt(() => k.resolve(useInterface<Other>()))) },
        ],
      });
      export const dep = attempt(() => c.resolve(useInterface<Dep>()));
      export const other = attempt(() => c.resolve(Other));
      export const a = attempt(() => c.resolve(A).value);
      export const b = attempt(() => c.resolve(B).value);
      export const d = attempt(() => c.resolve(C).value);
      export const e = attempt(() => c.resolve(D).value);
    `);

    expect(app.a).toBe(app.dep);
    expect(app.b).toBe(app.dep);
    expect(app.d).toBe(app.other);
    expect(app.e).toBe(app.other);
    expect(app.dep.name).toBe('dep');
    expect(app.other.name).toBe('other');
  });

  it('partial and parent', async () => {
    const app = await run(`
      class Foo { readonly name = 'foo'; }
      class Bar { readonly name = 'bar'; }
      class Up { readonly name = 'up'; }
      class Top { readonly name = 'top'; }
      const part = definePartialConfig({ injections: [{ token: useInterface<Foo>(), provider: Foo }, { token: Bar }] });
      const parent = defineBuilderConfig({ injections: [{ token: useInterface<Up>(), provider: Up }, { token: Top }] });
      const c = defineBuilderConfig({ useContainer: parent, extends: [part], injections: [] });
      export const partial = attempt(() => [c.resolve(Foo), c.resolve(useInterface<Foo>()), c.resolve(useInterface<Bar>()), c.resolve(Bar)]);
      export const inherited = attempt(() => [c.resolve(Up), c.resolve(useInterface<Up>()), c.resolve(useInterface<Top>()), c.resolve(Top)]);
    `);

    expect(namesOf(app.partial)).toEqual(['foo', 'foo', 'bar', 'bar']);
    expect(app.partial[0]).toBe(app.partial[1]);
    expect(app.partial[2]).toBe(app.partial[3]);
    expect(namesOf(app.inherited)).toEqual(['up', 'up', 'top', 'top']);
    expect(app.inherited[0]).toBe(app.inherited[1]);
    expect(app.inherited[2]).toBe(app.inherited[3]);
  });

  it('declared parent', async () => {
    const app = await run(`
      class Foo { readonly name = 'foo'; }
      export const kept = new Foo();
      const old = {
        resolve(token: unknown): unknown {
          if (token === Foo) return kept;
          throw new Error('the old container has no ' + String(token));
        },
      };
      const legacy = declareContainerTokens<{ Foo: Foo }>(old);
      const c = defineBuilderConfig({ useContainer: legacy, injections: [] });
      export const byClass = attempt(() => c.resolve(Foo));
      export const byInterface = attempt(() => c.resolve(useInterface<Foo>()));
    `);

    expect(app.byInterface).toBe(app.kept);
    expect(app.byClass).toBe(app.kept);
  });

  it.each([
    'full open sync', 'full open async', 'full closed sync', 'full closed async',
    'minimal open sync', 'minimal open async', 'minimal closed sync', 'minimal closed async',
  ])('output profiles %s', async (variant) => {
    const [profile, mode, flavor] = variant.split(' ');
    const async = flavor === 'async';
    const optimization = mode === 'closed' ? "{ mode: 'closed', roots: [Foo, useInterface<Bar>()] }" : "{ mode: 'open' }";
    const app = await run(`
      class Foo { readonly name = 'foo'; }
      class Bar { readonly name = 'bar'; }
      class Uses {}
      const c = defineBuilderConfig({
        runtime: { profile: '${profile}' },
        optimization: ${optimization},
        injections: [
          { token: useInterface<Foo>(), ${async ? 'useFactory: true, dependencies: [], provider: async () => new Foo()' : 'provider: Foo'} },
          { token: Bar },
          ${async ? '{ token: Uses, useFactory: true, dependencies: [Foo], provider: async () => new Uses() },' : ''}
        ],
      });
      export async function read() {
        ${async ? 'await c.initialize();' : ''}
        return [
          attempt(() => c.resolve(Foo) === c.resolve(useInterface<Foo>())),
          attempt(() => c.resolve(Bar) === c.resolve(useInterface<Bar>())),
        ];
      }
    `);

    expect(await app.read()).toEqual([true, true]);
  });

  it('closed parent', async () => {
    const app = await run(`
      class Foo { readonly name = 'foo'; }
      const parent = defineBuilderConfig({
        optimization: { mode: 'closed', roots: [useInterface<Foo>()] },
        injections: [{ token: Foo }],
      });
      const c = defineBuilderConfig({ useContainer: parent, injections: [] });
      export const same = attempt(() => c.resolve(useInterface<Foo>()) === parent.resolve(Foo));
    `);

    expect(app.same).toBe(true);
  });

  it('override in another file', async () => {
    const errors = await rolldownBuildErrors({
      'container.ts': `${HEADER}
        export class Foo { readonly name: string = 'foo'; }
        class Fake { readonly name: string = 'fake'; }
        export const c = defineBuilderConfig({ injections: [{ token: useInterface<Foo>(), provider: Fake }] });
      `,
      'app.ts': "import { c, Foo } from './container';\nexport const mock = () => c.override(Foo, () => new Foo());\n",
    });

    expect(errors).toContain("NEO_MISSING_PROVIDER: 'Foo' is registered by useInterface<Foo>(), and the class Foo is written here");
  });

  it('reference output', async () => {
    expect(await referenceAnswers()).toEqual([true, true]);
  });

  it.each([128, 129])('shared table %i', async (count) => {
    const names = Array.from({ length: count }, (_, index) => `S${index}`);
    const app = await run(`
      ${names.map((name) => `class ${name} { readonly name = '${name}'; }`).join('\n')}
      const c = defineBuilderConfig({
        injections: [
          { token: useInterface<S0>(), provider: S0 },
          ${names.slice(1).map((name) => `{ token: ${name} },`).join('\n')}
        ],
      });
      export const first = attempt(() => c.resolve(S0) === c.resolve(useInterface<S0>()));
      export const last = attempt(() => c.resolve(useInterface<S${count - 1}>()) === c.resolve(S${count - 1}));
    `);

    expect([app.first, app.last]).toEqual([true, true]);
  });

  it('two containers', async () => {
    const app = await run(`
      class Foo { readonly name = 'foo'; }
      const one = defineBuilderConfig({ name: 'one', injections: [{ token: useInterface<Foo>(), provider: Foo }] });
      const two = defineBuilderConfig({ name: 'two', injections: [{ token: Foo }] });
      export const first = attempt(() => [one.resolve(Foo), one.resolve(useInterface<Foo>())]);
      export const second = attempt(() => [two.resolve(useInterface<Foo>()), two.resolve(Foo)]);
    `);

    expect([namesOf(app.first), namesOf(app.second)]).toEqual([['foo', 'foo'], ['foo', 'foo']]);
    expect(app.first[0]).toBe(app.first[1]);
    expect(app.second[0]).toBe(app.second[1]);
    expect(app.first[0]).not.toBe(app.second[0]);
  });

  it('child in the other form', async () => {
    const app = await run(`
      class Foo { readonly name: string = 'foo'; }
      class Fake extends Foo { override readonly name: string = 'fake'; }
      class Step { readonly name: string = 'step'; }
      class FakeStep extends Step { override readonly name: string = 'fake step'; }
      const byClass = defineBuilderConfig({ injections: [{ token: Foo }, { token: Step, provider: Step, multi: true }] });
      const overInterface = defineBuilderConfig({
        useContainer: byClass,
        injections: [
          { token: useInterface<Foo>(), provider: Fake, scoped: true },
          { token: useInterface<Step>(), provider: FakeStep, multi: true, scoped: true },
        ],
      });
      const byInterface = defineBuilderConfig({
        injections: [{ token: useInterface<Foo>(), provider: Foo }, { token: useInterface<Step>(), provider: Step, multi: true }],
      });
      const overClass = defineBuilderConfig({
        useContainer: byInterface,
        injections: [{ token: Foo, provider: Fake, scoped: true }, { token: Step, provider: FakeStep, multi: true, scoped: true }],
      });
      const read = (c: any) => ({
        single: attempt(() => [c.resolve(Foo), c.resolve(useInterface<Foo>())]),
        all: attempt(() => [c.resolveAll(Step), c.resolveAll(useInterface<Step>())]),
      });
      export const first = read(overInterface);
      export const second = read(overClass);
      class Job { readonly name: string = 'job'; }
      class FakeJob extends Job { override readonly name: string = 'fake job'; }
      const jobs = defineBuilderConfig({ injections: [{ token: useInterface<Job>(), provider: Job, multi: true }] });
      const moreJobs = defineBuilderConfig({ useContainer: jobs, injections: [{ token: Job, provider: FakeJob, multi: true, scoped: true }] });
      export const allJobs = attempt(() => moreJobs.resolveAll(useInterface<Job>()));
    `);

    // No resolve names `Job` by the class here: the list of the child still answers its interface token.
    expect(namesOf(app.allJobs)).toEqual(['fake job']);

    for (const child of [app.first, app.second]) {
      expect(namesOf(child.single)).toEqual(['fake', 'fake']);
      expect(child.single[0]).toBe(child.single[1]);
      const [byClass, byInterface] = child.all.map(namesOf);
      expect(byClass).toContain('fake step');
      expect(byClass).toEqual(byInterface);
    }
  });

  it('other provider', async () => {
    const files = {
      'foo.ts': `
        export class Foo { readonly name: string = 'real'; }
        (globalThis as any).__realFooIsLoaded = 'REAL_FOO_MARK';
      `,
      'container.ts': `
        import type { Foo } from './foo';
        class Fake { readonly name: string = 'fake'; }
        export const c = defineBuilderConfig({ injections: [{ token: useInterface<Foo>(), provider: Fake }] });
      `,
    };
    const byClass = await rolldownBuildErrors({
      'app.ts': "import { c } from './container';\nimport { Foo } from './foo';\nexport const name = c.resolve(Foo).name;\n",
      'foo.ts': files['foo.ts'],
      'container.ts': HEADER + files['container.ts'],
    });
    const byInterface = await bundle({
      'app.ts': `
        import { c } from './container';
        import type { Foo } from './foo';
        export const name = attempt(() => c.resolve(useInterface<Foo>()).name);
      `,
      ...files,
    });

    expect(byClass).toContain("'Foo' is registered by useInterface<Foo>(), and the class Foo is written here");
    expect(byInterface.app.name).toBe('fake');
    expect(byInterface.code).not.toContain('REAL_FOO_MARK');
  });

  it('unimportable classes', async () => {
    const app = await run(`
      import { c } from './container';
      import { Foo } from './foo';
      import { byHidden, hiddenToken } from './hidden';
      export const foo = attempt(() => c.resolve(Foo) === c.resolve(useInterface<Foo>()));
      export const hidden = attempt(() => c.resolve(hiddenToken).name);
      export const hiddenByClass = attempt(() => byHidden(c));
      export const nothing = attempt(() => c.resolve(undefined as any));
    `, {
      'foo.ts': "export class Foo { readonly name = 'foo'; }",
      'hidden.ts': `
        class Hidden { readonly name = 'hidden'; }
        export declare class Ghost { name: string; }
        export const hiddenToken = useInterface<Hidden>();
        export const part = definePartialConfig({
          injections: [
            { token: useInterface<Hidden>(), useFactory: true, dependencies: [], provider: () => new Hidden() },
            { token: useInterface<Ghost>(), useFactory: true, dependencies: [], provider: () => ({ name: 'ghost' }) },
          ],
        });
        export function byHidden(c: any): unknown { return c.resolve(Hidden); }
        export function neverCalled(c: any): unknown { return c.resolve(Ghost); }
      `,
      'container.ts': `
        import { Foo } from './foo';
        import { part } from './hidden';
        export const c = defineBuilderConfig({ extends: [part], injections: [{ token: useInterface<Foo>(), provider: Foo }] });
      `,
    });

    expect(app.foo).toBe(true);
    expect(app.hidden).toBe('hidden');
    expect(app.hiddenByClass).toContain('Service not found or token not registered: Hidden');
    // `Ghost` has no value at run time: no key is written for it, so no key reads as `undefined`.
    expect(app.nothing).toContain('Service not found');
  });

  it('resolve in another file', async () => {
    const app = await run(`
      import { byClass } from './by-class';
      import { byInterface } from './by-interface';
      export const first = byClass();
      export const second = byInterface();
    `, {
      'foo.ts': "export class Foo { readonly name: string = 'foo'; }\nexport class Bar { readonly name = 'bar'; }",
      'container.ts': `
        import { Foo, Bar } from './foo';
        class Fake { readonly name = 'fake'; }
        class Holder {}
        export const c = defineBuilderConfig({ injections: [
          { token: useInterface<Foo>(), provider: Fake },
          { token: Bar },
          { token: Holder, useFactory: true, dependencies: [Foo], provider: () => new Holder() },
        ] });
      `,
      'by-class.ts': `
        import { c } from './container';
        import { Foo } from './foo';
        export function byClass() { return attempt(() => c.resolve(Foo).name); }
      `,
      'by-interface.ts': `
        import { c } from './container';
        import type { Bar } from './foo';
        export function byInterface() { return attempt(() => c.resolve(useInterface<Bar>()).name); }
      `,
    });

    expect(app.first).toBe('fake');
    expect(app.second).toBe('bar');
  });

  it('destructured factory context', async () => {
    const app = await run(`
      import { fromHelper } from './helper';
      import { Far } from './far';
      class Direct { readonly name = 'direct'; }
      class Renamed { readonly name = 'renamed'; }
      class Many { readonly name = 'many'; }
      class Step { readonly name = 'step'; }
      class A { constructor(readonly value: unknown) {} }
      class B { constructor(readonly value: unknown) {} }
      class C { constructor(readonly value: unknown) {} }
      class D { constructor(readonly value: unknown) {} }
      class E { constructor(readonly value: unknown) {} }
      const c = defineBuilderConfig({
        injections: [
          { token: useInterface<Direct>(), provider: Direct },
          { token: useInterface<Renamed>(), provider: Renamed },
          { token: useInterface<Many>(), provider: Many },
          { token: useInterface<Step>(), provider: Step, multi: true },
          { token: useInterface<Far>(), provider: Far },
          { token: A, useFactory: true, dependencies: [Direct], provider: ({ resolve }) => new A(attempt(() => resolve(Direct).name)) },
          { token: B, useFactory: true, dependencies: [useInterface<Renamed>()], provider: ({ resolve: read }) => new B(attempt(() => read(Renamed).name)) },
          { token: C, useFactory: true, dependencies: [Many], provider: ({ resolveMany }) => new C(attempt(() => resolveMany([Many])[0].name)) },
          { token: D, useFactory: true, dependencies: [{ all: Step }], provider: ({ resolveAll }) => new D(attempt(() => resolveAll(Step)[0].name)) },
          { token: E, useFactory: true, dependencies: [Far], provider: (context) => new E(fromHelper(context)) },
        ],
      });
      export const values = [A, B, C, D, E].map((token: any) => attempt(() => c.resolve(token).value));
    `, {
      'far.ts': "export class Far { readonly name = 'far'; }",
      'helper.ts': `
        import type { FactoryContext } from '@djodjonx/neosyringe';
        import { Far } from './far';
        export function fromHelper({ resolve }: FactoryContext): unknown { return attempt(() => resolve(Far).name); }
      `,
    });

    expect(app.values).toEqual(['direct', 'renamed', 'many', 'step', 'far']);
  });

  it('class exported apart from its declaration', async () => {
    const app = await run(`
      import { c } from './container';
      import { Named } from './named';
      import Fallback from './fallback';
      import { Renamed } from './barrel';
      export const names = [
        attempt(() => c.resolve(Named).name),
        attempt(() => c.resolve(Fallback).name),
        attempt(() => c.resolve(Renamed).name),
      ];
    `, {
      'named.ts': "class Named { readonly name: string = 'named'; }\nexport { Named };",
      'fallback.ts': "class Fallback { readonly name: string = 'fallback'; }\nexport default Fallback;",
      'inner.ts': "class Inner { readonly name: string = 'inner'; }\nexport { Inner as Outer };",
      'barrel.ts': "export { Outer as Renamed } from './inner';",
      'listed.ts': `
        import { Named } from './named';
        import Fallback from './fallback';
        import { Renamed } from './barrel';
        class Holder {}
        export const listed = definePartialConfig({
          expects: [useInterface<Named>(), useInterface<Fallback>(), useInterface<Renamed>()],
          injections: [{ token: Holder, useFactory: true, dependencies: [Named, Fallback, Renamed], provider: () => new Holder() }],
        });
      `,
      'container.ts': `
        import type { Named } from './named';
        import type Fallback from './fallback';
        import type { Renamed } from './barrel';
        import { listed } from './listed';
        class FakeNamed { readonly name: string = 'fake named'; }
        class FakeFallback { readonly name: string = 'fake fallback'; }
        class FakeRenamed { readonly name: string = 'fake renamed'; }
        export const c = defineBuilderConfig({
          extends: [listed],
          injections: [
            { token: useInterface<Named>(), provider: FakeNamed },
            { token: useInterface<Fallback>(), provider: FakeFallback },
            { token: useInterface<Renamed>(), provider: FakeRenamed },
          ],
        });
      `,
    });

    expect(app.names).toEqual(['fake named', 'fake fallback', 'fake renamed']);
  });

  it('class declared after the container', async () => {
    // Built by webpack, which keeps a class declaration: a read of it before its line throws. Rolldown writes a \`var\`.
    const app = await runWithWebpack(`
      class Bar { readonly name = 'bar'; }
      const open = defineBuilderConfig({ injections: [{ token: useInterface<Foo>(), provider: Foo }, { token: Bar }] });
      const closed = defineBuilderConfig({
        name: 'closed',
        optimization: { mode: 'closed', roots: [useInterface<Foo>(), Bar, { all: useInterface<Step>() }] },
        injections: [{ token: useInterface<Foo>(), provider: Foo }, { token: Bar }, { token: useInterface<Step>(), provider: Step, multi: true }],
      });
      const unknown: any[] = [undefined];
      class Fake { readonly name: string = 'fake'; }
      class Uses { constructor(readonly value: string) {} }
      const made = defineBuilderConfig({
        name: 'made',
        injections: [
          { token: useInterface<Only>(), provider: Fake },
          { token: Bar },
          { token: Uses, useFactory: true, dependencies: [Only, Bar], provider: (k) => new Uses(k.resolve(Bar).name) },
        ],
      });
      class Up { readonly name = 'up'; }
      const parent = defineBuilderConfig({ name: 'parent', injections: [{ token: Up }] });
      class Holder {}
      const child = defineBuilderConfig({ name: 'child', useContainer: parent, injections: [
        { token: useInterface<Later>(), provider: Fake },
        { token: Holder, useFactory: true, dependencies: [Later], provider: () => new Holder() },
      ] });
      // Read before the classes below are declared: none of these reads may touch them.
      // A class the parent holds is a miss of the child: it passes every key of the child.
      export const upEarly = attempt(() => child.resolve(Up).name);
      // The factory never asks for \`Only\`.
      export const usesEarly = attempt(() => made.resolve(Uses).value);
      export const early = attempt(() => [open.resolve(Bar), open.resolve(useInterface<Bar>()), closed.resolve(Bar), closed.resolve(useInterface<Bar>())]);
      export const unknownEarly = [
        attempt(() => open.resolve(unknown[0])),
        attempt(() => closed.resolve(unknown[0])),
        attempt(() => closed.resolveAll(unknown[0])),
      ];
      class Foo { readonly name = 'foo'; }
      class Step { readonly name = 'step'; }
      export const inOpen = attempt(() => [open.resolve(Foo), open.resolve(useInterface<Foo>())]);
      export const inClosed = attempt(() => [closed.resolve(Foo), closed.resolve(useInterface<Foo>())]);
      export const steps = attempt(() => [closed.resolveAll(Step)[0].name, closed.resolveAll(useInterface<Step>())[0].name]);
      const single: any[] = [Step];
      export const listOnly = attempt(() => closed.resolve(single[0]));
      class Only { readonly name: string = 'only'; }
      export const only = attempt(() => made.resolve(Only).name);
      class Later { readonly name: string = 'later'; }
      export const later = attempt(() => child.resolve(Later).name);
    `);

    expect(namesOf(app.inOpen)).toEqual(['foo', 'foo']);
    expect(app.inOpen[0]).toBe(app.inOpen[1]);
    expect(namesOf(app.inClosed)).toEqual(['foo', 'foo']);
    expect(app.inClosed[0]).toBe(app.inClosed[1]);
    expect(app.steps).toEqual(['step', 'step']);
    expect(app.usesEarly).toBe('bar');
    expect(app.only).toBe('fake');
    expect([app.upEarly, app.later]).toEqual(['up', 'fake']);
    expect(namesOf(app.early)).toEqual(['bar', 'bar', 'bar', 'bar']);
    expect(app.unknownEarly[0]).toContain('Service not found');
    expect(app.unknownEarly[1]).toContain('NEO_ROOT_NOT_EXPORTED');
    expect(app.unknownEarly[2]).toContain('NEO_ROOT_NOT_EXPORTED');
    // A root of the list is not a root of the single read.
    expect(app.listOnly).toContain('NEO_ROOT_NOT_EXPORTED');
  });

  it('scope input', async () => {
    const app = await run(`
      class Request { constructor(readonly id: string = 'none') {} }
      class Uses {}
      const template = defineBuilderConfig({ scopeInputs: [useInterface<Request>()], injections: [
        { token: Uses, scoped: true, useFactory: true, dependencies: [Request], provider: () => new Uses() },
      ] });
      export const given = new Request('r1');
      const scope = template.createScope({ values: [{ token: useInterface<Request>(), useValue: given }] });
      export const byClass = attempt(() => scope.resolve(Request));
      export const byInterface = attempt(() => scope.resolve(useInterface<Request>()));
    `);

    expect(app.byInterface).toBe(app.given);
    expect(app.byClass).toBe(app.given);
  });

  // The project includes `**/*.ts`. `outside.tsx` is imported through an alias of the bundler alone, so no file of the program
  // imports it, and it is reached two imports below the entry: the container is compiled before the plugin has seen it.
  const fromOutside = async (container: string, read: string): Promise<unknown> => {
    const { code } = await buildWithRolldown({
      'attempt.ts': ATTEMPT,
      'container.ts': HEADER + container,
      'outside.tsx': HEADER + "import { attempt } from './attempt';\n" + read,
      'step.ts': "// @ts-ignore: an alias of the bundler\nexport { answer } from '#outside';\n",
      'app.ts': "import './container';\nexport { answer } from './step';\n",
    }, { alias: { '#outside': './outside.tsx' } });
    return execute(code).answer;
  };

  it('outside, by class', async () => {
    const answer = await fromOutside(`
      export class Foo { readonly name = 'foo'; }
      export const c = defineBuilderConfig({ injections: [{ token: useInterface<Foo>(), provider: Foo }] });
    `, `
      import { c, Foo } from './container';
      export const answer = attempt(() => c.resolve(Foo).name);
    `);

    expect(answer).toBe('foo');
  });

  it('outside, by interface', async () => {
    const answer = await fromOutside(`
      export class Bar { readonly name = 'bar'; }
      export const c = defineBuilderConfig({ injections: [{ token: Bar }] });
    `, `
      import { c } from './container';
      import type { Bar } from './container';
      export const answer = attempt(() => c.resolve(useInterface<Bar>()).name);
    `);

    expect(answer).toBe('bar');
  });

  it('declared parent without value', async () => {
    const errorsOf = (declaration: string) => rolldownBuildErrors({
      'foo.ts': declaration,
      'app.ts': `${HEADER}
        import type { Foo } from './foo';
        const old = { resolve(token: unknown): unknown { return token; } };
        const legacy = declareContainerTokens<{ Foo: Foo }>(old);
        const c = defineBuilderConfig({ useContainer: legacy, injections: [] });
        export const value = c.resolve(useInterface<Foo>());
      `,
    });

    const refusal = "'Foo' is a class of the old container that generated code cannot import, and useInterface<Foo>() is written here";

    expect(await errorsOf('class Foo {}\nexport type { Foo };')).toContain(refusal);
    expect(await errorsOf('export declare class Foo {}')).toContain(refusal);
  });

  it('fake: interface only', async () => {
    const { code, app } = await bundle({
      'app.ts': `
        import { c } from './container';
        import type { Foo } from './foo';
        export const name = attempt(() => c.resolve(useInterface<Foo>()).name);
      `,
      'foo.ts': `
        export class Foo { readonly name: string = 'real'; }
        (globalThis as any).__realFooIsLoaded = 'REAL_FOO_MARK';
      `,
      'container.ts': `
        import type { Foo } from './foo';
        class Fake { readonly name: string = 'fake'; }
        export const c = defineBuilderConfig({ injections: [{ token: useInterface<Foo>(), provider: Fake }] });
      `,
      // Another container of the program holds the real class. The bundle does not import this file.
      'real.ts': `
        import { Foo } from './foo';
        export const real = defineBuilderConfig({ injections: [{ token: Foo }] });
        export const read = () => real.resolve(Foo);
      `,
    });

    expect(app.name).toBe('fake');
    expect(code).not.toContain('REAL_FOO_MARK');
  });

  it('unwritten, modes', async () => {
    const variants = ['full', 'minimal'].flatMap((profile) => ['open', 'closed'].flatMap((mode) =>
      ['sync', 'async'].map((flavor) => ({ profile, mode, async: flavor === 'async', name: `c_${profile}_${mode}_${flavor}` }))));
    const app = await run(`
      import { barId } from './outside';
      import { Bar } from './bar';
      class Foo { readonly name = 'foo'; }
      class Slow { readonly name = 'slow'; }
      // Read through lists: no line of the program writes these spellings.
      const classes: any[] = [Foo];
      const ids: any[] = [barId];
      ${variants.map(({ profile, mode, async, name }) => `
      const ${name} = defineBuilderConfig({
        name: '${name}',
        runtime: { profile: '${profile}' },
        optimization: ${mode === 'closed' ? '{ mode: \'closed\', roots: [useInterface<Foo>(), Bar] }' : "{ mode: 'open' }"},
        injections: [
          { token: useInterface<Foo>(), provider: Foo },
          { token: Bar },
          ${async ? "{ token: Slow, useFactory: true, dependencies: [], provider: async () => new Slow() }," : ''}
        ],
      });`).join('')}
      export async function read() {
        const answers: Record<string, unknown> = {};
        ${variants.map(({ async, name }) => `
        ${async ? `await ${name}.initialize();` : ''}
        answers['${name}'] = [attempt(() => ${name}.resolve(classes[0]).name), attempt(() => ${name}.resolve(ids[0]).name)];`).join('')}
        return answers;
      }
    `, {
      // Outside the program: the one place that writes the interface spelling of \`Bar\`.
      'bar.ts': "export class Bar { readonly name = 'bar'; }",
      'outside.tsx': `
        import type { Bar } from './bar';
        export const barId = useInterface<Bar>();
      `,
    });

    expect(await app.read()).toEqual(Object.fromEntries(variants.map(({ name }) => [name, ['foo', 'bar']])));
  });

  it('unwritten, parents', async () => {
    const app = await run(`
      class Foo { readonly name = 'foo'; }
      class Up { readonly name = 'up'; }
      class Old { readonly name = 'old'; }
      class Step { readonly name: string = 'step'; }
      class First { readonly name: string = 'first'; }
      class Second { readonly name: string = 'second'; }
      class Uses { constructor(readonly value: unknown) {} }
      interface Other { readonly name: string }
      const lists = defineBuilderConfig({ name: 'lists', injections: [
        { token: useInterface<Step>(), provider: First, multi: true },
        { token: useInterface<Step>(), provider: Second, multi: true },
      ] });
      // One child reads the class from the dependencies of a factory, the other as the provider of another token.
      const listed = defineBuilderConfig({ name: 'listed', useContainer: lists, injections: [
        { token: Uses, useFactory: true, dependencies: [{ all: Step }], provider: (k) => new Uses(k.resolveAll(Step).map((step) => step.name)) },
      ] });
      const provided = defineBuilderConfig({ name: 'provided', useContainer: lists, injections: [{ token: useInterface<Other>(), provider: Step }] });
      export const kept = new Old();
      const part = definePartialConfig({ injections: [{ token: useInterface<Foo>(), provider: Foo }] });
      const top = defineBuilderConfig({ name: 'top', injections: [{ token: useInterface<Up>(), provider: Up }] });
      const middle = defineBuilderConfig({ name: 'middle', useContainer: top, injections: [] });
      const c = defineBuilderConfig({ name: 'c', useContainer: middle, extends: [part], injections: [] });
      const legacy = declareContainerTokens<{ Old: Old }>({
        resolve(token: unknown): unknown {
          if (token === Old) return kept;
          throw new Error('the old container has no ' + String(token));
        },
      });
      const over = defineBuilderConfig({ name: 'over', useContainer: legacy, injections: [] });
      const classes: any[] = [Foo, Up, Old, Step];
      export const context = attempt(() => listed.resolve(Uses).value);
      export const many = [
        attempt(() => listed.resolveAll(classes[3]).map((step: any) => step.name)),
        attempt(() => provided.resolveAll(classes[3]).map((step: any) => step.name)),
      ];
      export const answers = [
        attempt(() => c.resolve(classes[0]).name),
        attempt(() => c.resolve(classes[1]).name),
        attempt(() => over.resolve(classes[2]).name),
      ];
    `);

    expect(app.answers).toEqual(['foo', 'up', 'old']);
    expect(app.context).toEqual(['first', 'second']);
    expect(app.many).toEqual([['first', 'second'], ['first', 'second']]);
  });

  it('unwritten, parent lists in every mode', async () => {
    const variants = ['full', 'minimal'].flatMap((profile) => ['open', 'closed'].flatMap((mode) =>
      ['sync', 'async'].map((flavor) => ({ profile, mode, async: flavor === 'async', name: `c_${profile}_${mode}_${flavor}` }))));
    const app = await run(`
      class Step { readonly name: string = 'step'; }
      class First { readonly name: string = 'first'; }
      class Uses { constructor(readonly value: unknown) {} }
      class Slow {}
      const lists = defineBuilderConfig({ name: 'lists', injections: [{ token: useInterface<Step>(), provider: First, multi: true }] });
      const classes: any[] = [Step];
      ${variants.map(({ profile, mode, async, name }) => `
      const ${name} = defineBuilderConfig({
        name: '${name}',
        useContainer: lists,
        runtime: { profile: '${profile}' },
        optimization: ${mode === 'closed' ? `{ mode: 'closed', roots: [Uses${async ? ', Slow' : ''}] }` : "{ mode: 'open' }"},
        injections: [
          { token: Uses, useFactory: true, dependencies: [{ all: Step }], provider: (k) => new Uses(k.resolveAll(Step).map((step) => step.name)) },
          ${async ? '{ token: Slow, useFactory: true, dependencies: [], provider: async () => new Slow() },' : ''}
        ],
      });`).join('')}
      export async function read() {
        const answers: Record<string, unknown> = {};
        ${variants.map(({ mode, async, name }) => `
        ${async ? `await ${name}.initialize();` : ''}
        answers['${name}'] = [
          attempt(() => ${name}.resolve(Uses).value),
          ${mode === 'open' ? `attempt(() => ${name}.resolveAll(classes[0]).map((step: any) => step.name)),` : ''}
        ];`).join('')}
        return answers;
      }
    `);

    // A closed child cannot export a list of its parent: its factory is the one reader.
    expect(await app.read()).toEqual(Object.fromEntries(variants.map(({ mode, name }) => [name, mode === 'open' ? [['first'], ['first']] : [['first']]])));
  });

  it('unwritten, parent lists, reference output', async () => {
    expect(await referenceLists()).toEqual([['first'], ['first']]);
  });
});

/**
 * The reference emitter, which the plugin does not offer: its class, written after the declarations of the classes and
 * built by Rolldown, which strips the types.
 */
async function referenceAnswers(): Promise<unknown> {
  const classes = 'export class Foo {}\nexport class Bar {}\n';
  const view = openSingleFile('class-interface-token-reference.ts', `${HEADER}${classes}
    export const c = defineBuilderConfig({ injections: [{ token: useInterface<Foo>(), provider: Foo }, { token: Bar }] });
    c.resolve(Foo);
    c.resolve(useInterface<Bar>());
  `);
  // The built core, as the plugin loads it.
  const core = createRequire(path.resolve('packages/unplugin/package.json'));
  const { Analyzer } = core('@djodjonx/neosyringe-core/analyzer') as typeof import('@djodjonx/neosyringe-core/analyzer');
  const { Generator } = core('@djodjonx/neosyringe-core/generator') as typeof import('@djodjonx/neosyringe-core/generator');
  const [graph] = new Analyzer(view, { root: process.cwd(), validation: 'strict' }).extractAll();
  const generated = new Generator(graph, { directSymbolNames: true, debugHelpers: false, testOverrides: false, emitter: 'reference' }).generate();
  const container = /^class (NeoContainer\w*) \{/m.exec(generated)?.[1];
  const [foo, bar] = [...graph.nodes.keys()].map((id) => JSON.stringify(id));
  const { code } = await buildWithRolldown({
    'app.ts': `${ATTEMPT}${classes}${generated}
      const c = new ${container}();
      export const answers = [
        attempt(() => c.resolve(Foo) === c.resolve(${foo})),
        attempt(() => c.resolve(Bar) === c.resolve(${bar})),
      ];
    `,
  });
  return execute(code).answers;
}

/** The reference emitter on a multi token of a parent whose class only the child reads. Each container in its own scope. */
async function referenceLists(): Promise<unknown> {
  const classes = `export class Step { readonly name: string = 'step'; }
export class First { readonly name: string = 'first'; }
export class Uses { constructor(readonly value: unknown) {} }
`;
  const view = openSingleFile('class-interface-token-lists.ts', `${HEADER}${classes}
    export const lists = defineBuilderConfig({ name: 'lists', injections: [{ token: useInterface<Step>(), provider: First, multi: true }] });
    export const child = defineBuilderConfig({ name: 'child', useContainer: lists, injections: [
      { token: Uses, useFactory: true, dependencies: [{ all: Step }], provider: (k) => new Uses(k.resolveAll(Step).map((step) => step.name)) },
    ] });
  `);
  const core = createRequire(path.resolve('packages/unplugin/package.json'));
  const { Analyzer } = core('@djodjonx/neosyringe-core/analyzer') as typeof import('@djodjonx/neosyringe-core/analyzer');
  const { Generator } = core('@djodjonx/neosyringe-core/generator') as typeof import('@djodjonx/neosyringe-core/generator');
  const graphs = new Analyzer(view, { root: process.cwd(), validation: 'strict' }).extractAll();
  const written = (name: string, legacy: string): string => {
    const graph = graphs.find((found) => found.containerName === name);
    if (graph === undefined) throw new Error(`no container ${name}`);
    const generated = new Generator(graph, { directSymbolNames: true, debugHelpers: false, testOverrides: false, emitter: 'reference' }).generate();
    const container = /^class (NeoContainer\w*) \{/m.exec(generated)?.[1];
    return `const ${name} = (() => {\n${generated}\nreturn new ${container}(${legacy});\n})();\n`;
  };
  const { code } = await buildWithRolldown({
    'app.ts': `${ATTEMPT}${classes}${written('lists', '')}${written('child', '[lists]')}
      const asked: any[] = [Step];
      export const answers = [
        attempt(() => child.resolve(Uses).value),
        attempt(() => child.resolveAll(asked[0]).map((step: any) => step.name)),
      ];
    `,
  });
  return execute(code).answers;
}
