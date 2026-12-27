import { describe, expect, it } from 'vitest';
import { Analyzer } from '../../src/analyzer';
import { createVirtualProgram } from '../helpers/createVirtualProgram';
import { analysisContext } from '../helpers/analysisContext';
import { spanTextOf } from '../helpers/spanText';

/**
 * `Foo` is registered by `useInterface<Foo>()` over a fake: no container reads the class, so no built container answers it.
 * Every read that writes it by its class is refused. `roots` stays accepted (#574).
 */
const SOURCE = `
import { defineBuilderConfig, definePartialConfig, useInterface } from '@djodjonx/neosyringe';
class Foo { run(): number { return 1; } }
class Fake { run(): number { return 2; } }
class Many { run(): number { return 1; } }
class OtherMany { run(): number { return 2; } }
class Holder { constructor(readonly value: unknown) {} }

const part = definePartialConfig({ injections: [{ token: useInterface<Foo>(), provider: Fake }] });
const parent = defineBuilderConfig({
  name: 'parent',
  extends: [part],
  injections: [
    { token: useInterface<Many>(), provider: OtherMany, multi: true },
    { token: Holder, useFactory: true, dependencies: [useInterface<Foo>()], provider: (k) => new Holder(k.resolve(Foo)) },
  ],
});
const child = defineBuilderConfig({
  name: 'child',
  useContainer: parent,
  optimization: { mode: 'open' },
  injections: [],
});
const closed = defineBuilderConfig({
  name: 'closed',
  optimization: { mode: 'closed', roots: [Foo] },
  injections: [{ token: useInterface<Foo>(), provider: Fake }],
});

parent.resolve(Foo);
parent.resolveMany([Foo, useInterface<Foo>()]);
parent.resolveAll(Many);
child.resolve(Foo);
closed.resolve(useInterface<Foo>());
`;

describe('a class spelling no built container answers', () => {
  it('refuses each read', () => {
    const errors = new Analyzer(createVirtualProgram('key-refusal.ts', SOURCE), analysisContext()).extractAllErrors();
    const seen = errors.map((error) => `${error.code} ${spanTextOf(error)}`);

    // `resolve`, a `resolveMany` item, `resolveAll`, a parent and a partial, then the factory context. `roots: [Foo]` passes.
    expect(seen.sort()).toEqual([
      'NEO_MISSING_PROVIDER Foo',
      'NEO_MISSING_PROVIDER child.resolve(Foo)',
      'NEO_MISSING_PROVIDER parent.resolve(Foo)',
      'NEO_MISSING_PROVIDER parent.resolveAll(Many)',
      'NEO_UNDECLARED_FACTORY_DEP k.resolve(Foo)',
    ]);
  });
});

/** The same registrations, overridden. The file calls no `resolve`. */
const OVERRIDES = `
import { defineBuilderConfig, useInterface, type Container } from '@djodjonx/neosyringe';
class Foo { run(): number { return 1; } }
class Fake { run(): number { return 2; } }
class Many { run(): number { return 1; } }
class OtherMany { run(): number { return 2; } }
class Unregistered {}
class Priv {}
class Pruned {}
class Holder { constructor(readonly priv: Priv) {} }

const parent = defineBuilderConfig({
  name: 'parent',
  injections: [
    { token: useInterface<Foo>(), provider: Fake },
    { token: useInterface<Many>(), provider: OtherMany, multi: true },
  ],
});
const closed = defineBuilderConfig({
  name: 'closed',
  optimization: { mode: 'closed', roots: [Holder] },
  injections: [{ token: Priv }, { token: Pruned }, { token: Holder }],
});
declare const entries: [typeof Foo, () => Foo][];
declare const opaque: { __brand: 'InterfaceToken'; __type: Foo };
declare const typed: Container;

parent.override(Foo, () => new Foo());
parent.override(Many, () => new Many());
parent.overrideMany([[useInterface<Foo>(), () => new Foo()], [Foo, () => new Foo()]]);

// Accepted by the build, as before.
parent.override(useInterface<Foo>(), () => new Foo());
parent.override(useInterface<Many>(), () => new Many());
parent.override(Unregistered, () => new Unregistered());
parent.override(opaque, () => new Foo());
parent.overrideMany(entries);
typed.override(Foo, () => new Foo());
closed.override(Priv, () => new Priv());
closed.override(Pruned, () => new Pruned());
`;

describe('an override the built container cannot map', () => {
  it('refuses an override', () => {
    const errors = new Analyzer(createVirtualProgram('override-refusal.ts', OVERRIDES), analysisContext()).extractAllErrors();
    const seen = errors.map((error) => `${error.code} ${error.context?.reason} ${spanTextOf(error)}`);

    // `override` of a class over `useInterface<T>()`, `multi` included, and a literal `overrideMany` entry.
    expect(seen.sort()).toEqual([
      'NEO_MISSING_PROVIDER other-spelling Foo',
      'NEO_MISSING_PROVIDER other-spelling parent.override(Foo, () => new Foo())',
      'NEO_MISSING_PROVIDER other-spelling parent.override(Many, () => new Many())',
    ]);
  });
});
