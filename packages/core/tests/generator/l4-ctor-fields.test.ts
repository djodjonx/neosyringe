import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { build, type Built } from '../helpers/e17-build';
import { checkStrict, formatDiagnostic } from '../helpers/t23-program';

/**
 * Minimal async containers on the shared life base. The constructor is `super(); this.name = name;`: the six life
 * states are fields of the container class, each with its own initializer, so `create` runs no per-field assignment.
 */

const SOURCE = `
import { defineBuilderConfig } from '@djodjonx/neosyringe';
declare function defineBuilderConfig<T>(config: T): T;
export class ParentSvc { readonly value = 1; disposed = 0; dispose(): void { this.disposed += 1; } }
export class ChildSvc { readonly value = 2; disposed = 0; constructor(public parent: ParentSvc) {} dispose(): void { this.disposed += 1; } }
export class Ready { ready = false; disposed = 0; dispose(): void { this.disposed += 1; } }
const ready = async () => { const instance = new Ready(); instance.ready = true; return instance; };
export const parentBox = defineBuilderConfig({
  name: 'parent',
  runtime: { profile: 'minimal' },
  injections: [
    { token: ParentSvc },
    { token: Ready, useFactory: true, dependencies: [], provider: ready },
  ],
});
export const childBox = defineBuilderConfig({
  name: 'child',
  useContainer: parentBox,
  runtime: { profile: 'minimal' },
  injections: [
    { token: ChildSvc, dependencies: [ParentSvc] },
    { token: Ready, useFactory: true, dependencies: [], provider: ready },
  ],
});
`;

const OPTIMIZED_KEYS = ['_borrowed', '_closed', '_destroyWork', '_failure', '_initJournal', '_initRunning', '_initWork', '_state', 'instances', 'name'];
const REFERENCE_KEYS = [...OPTIMIZED_KEYS, '_neoFailedAt', 'overrides', 'resolveListeners'];
const FIELDS: readonly (readonly [string, string])[] = [
  ['_state', "'created'"],
  ['_initWork', 'undefined'],
  ['_failure', 'undefined'],
  ['_initRunning', 'false'],
  ['_closed', 'false'],
  ['_destroyWork', 'undefined'],
];

function classTexts(code: string): string[] {
  const found: string[] = [];
  for (const match of code.matchAll(/^class NeoContainer\w* extends /gm)) {
    const at = match.index ?? 0;
    const open = code.indexOf('{', at);
    let depth = 0;
    for (let index = open; index < code.length; index += 1) {
      const char = code[index];
      if (char === '{') depth += 1;
      else if (char === '}') {
        depth -= 1;
        if (depth === 0) {
          found.push(code.slice(at, index + 1));
          break;
        }
      }
    }
  }
  return found;
}

function constructorOf(text: string): { params: string; body: string } {
  const at = text.indexOf('constructor(');
  if (at < 0) throw new Error('missing constructor');
  const open = text.indexOf('{', text.indexOf(')', at));
  let depth = 0;
  for (let index = open; index < text.length; index += 1) {
    const char = text[index];
    if (char === '{') depth += 1;
    else if (char === '}') {
      depth -= 1;
      if (depth === 0) {
        return { params: text.slice(at, open).replace(/\s+/g, ' ').trim(), body: text.slice(open + 1, index).replace(/\s+/g, ' ').trim() };
      }
    }
  }
  throw new Error('unclosed constructor');
}

function own(box: object, key: string): unknown {
  return Reflect.get(box, key);
}

interface Shape {
  keys: string[];
  values: Record<string, unknown>;
}

const VALUE_KEYS = ['name', '_state', '_initRunning', '_closed', '_initWork', '_failure', '_destroyWork', '_initJournal'] as const;

/** Own keys, sorted, and the initial values of a container. */
function shapeOf(instance: object): Shape {
  const values: Record<string, unknown> = {};
  for (const key of VALUE_KEYS) values[key] = own(instance, key);
  return { keys: Object.keys(instance).sort(), values };
}

/** Parent, child and the scope of each, keyed `<export>` and `<export>.scope`. */
function shapesOf(boxes: Readonly<Record<string, object>>): Record<string, Shape> {
  const found: Record<string, Shape> = {};
  for (const [name, box] of Object.entries(boxes)) {
    found[name] = shapeOf(box);
    found[`${name}.scope`] = shapeOf(Reflect.apply(Reflect.get(box, 'createScope'), box, []) as object);
  }
  return found;
}

/**
 * Runs the whole module transpiled at ES2021 with `useDefineForClassFields: false` (what a consumer's tsconfig may say),
 * where a class field is an assignment after `super()` and not a define. `build()` only transpiles at ES2022.
 */
async function shapesAtEs2021(code: string, names: readonly string[]): Promise<Record<string, Shape>> {
  const js = ts.transpileModule(code.replace(/import\s*\{[^}]*\}\s*from\s*'@djodjonx\/neosyringe';\s*/g, ''), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2021, useDefineForClassFields: false },
  }).outputText;
  const record: { exports: Record<string, unknown> } = { exports: {} };
  const run = new Function('module', 'exports', 'require', 'useInterface', 'useProperty', 'probe', 'Symbol', js) as (
    module: typeof record,
    exports: typeof record.exports,
    require: (id: string) => unknown,
    useInterface: () => null,
    useProperty: () => null,
    probe: object,
    symbol: object,
  ) => void;
  run(record, record.exports, (id) => {
    throw new Error(`unexpected import ${id}`);
  }, () => null, () => null, {}, Symbol);
  const boxes: Record<string, object> = {};
  for (const name of names) {
    const box = record.exports[name];
    if (typeof box !== 'object' || box === null) throw new Error(`export ${name} is not a container`);
    boxes[name] = box;
  }
  try {
    return shapesOf(boxes);
  } finally {
    for (const box of Object.values(boxes).reverse()) await Reflect.apply(Reflect.get(box, 'destroy'), box, []);
  }
}

function checkModule(code: string): string[] {
  const module = code.replace(/import\s*\{[^}]*\}\s*from\s*'@djodjonx\/neosyringe';\s*/g, '');
  return checkStrict({
    dir: '/virtual/l4-ctor-fields',
    userSource: { file: 'user.ts', text: 'export {};\n' },
    outputs: [{ file: 'module.ts', code: module }],
    consumer: { file: 'consumer.ts', code: 'export {};\n' },
  }).map(formatDiagnostic);
}

async function release(...built: Built[]): Promise<void> {
  for (const item of built) await item.close();
}

describe('life-hoisted minimal container constructor', () => {
  it('P1 a life-hoisted minimal container constructs with name only, keeps its fields, keys and values, and typechecks', async () => {
    const optimized = build(SOURCE, { emitter: 'optimized', shared: true });
    const reference = build(SOURCE, { emitter: 'reference', shared: true });
    try {
      const classes = classTexts(optimized.code);
      expect(classes).toHaveLength(2);
      const [parent, child] = classes as [string, string];
      // A1: the body is `super(); this.name = name;`; the parent signature (parameter property `legacy`) is unchanged.
      expect(constructorOf(parent)).toEqual({ params: "constructor(name: string = 'NeoContainer')", body: 'super(); this.name = name;' });
      const childCtor = constructorOf(child);
      expect(childCtor.params).toMatch(/^constructor\( private legacy\?: \w+\[\], name: string = 'NeoContainer' \)$/);
      expect(childCtor.body).toBe('super(); this.name = name;');
      // A2: six protected fields, each with an initializer, on the container class and not on the life base.
      for (const text of classes) {
        for (const [field, initial] of FIELDS) {
          const declared = text.match(new RegExp(`^\\s*protected ${field}\\b[^;=]*= ${initial};$`, 'gm')) ?? [];
          expect(declared, `${field} in the container`).toHaveLength(1);
        }
      }
      expect(checkModule(optimized.code)).toEqual([]);
      // A3: own keys and initial values, parent, child and scope alike.
      for (const [built, keys] of [[optimized, OPTIMIZED_KEYS], [reference, REFERENCE_KEYS]] as const) {
        for (const name of ['parentBox', 'childBox']) {
          const expected = name === 'childBox' ? [...keys, 'legacy'].sort() : [...keys].sort();
          const box = built.box(name);
          const scope = Reflect.apply(Reflect.get(box, 'createScope'), box, []) as object;
          for (const instance of [box, scope]) {
            expect(Object.keys(instance).sort(), `${name} keys`).toEqual(expected);
            expect(own(instance, '_state')).toBe('created');
            expect(own(instance, '_initRunning')).toBe(false);
            expect(own(instance, '_closed')).toBe(false);
            expect(own(instance, '_initWork')).toBeUndefined();
            expect(own(instance, '_failure')).toBeUndefined();
            expect(own(instance, '_destroyWork')).toBeUndefined();
            expect(own(instance, '_initJournal')).toEqual([]);
          }
          expect(own(box, 'name')).toBe(name === 'childBox' ? 'child' : 'parent');
        }
      }
      // A2: the same own keys and initial values when the module is transpiled at ES2021 with useDefineForClassFields false.
      const names = ['parentBox', 'childBox'];
      const modern = shapesOf({ parentBox: optimized.box('parentBox'), childBox: optimized.box('childBox') });
      const legacy = await shapesAtEs2021(optimized.code, names);
      expect(Object.keys(legacy).sort()).toEqual(['childBox', 'childBox.scope', 'parentBox', 'parentBox.scope']);
      expect(legacy).toEqual(modern);
      expect(legacy['parentBox']?.keys).toEqual([...OPTIMIZED_KEYS].sort());
      expect(legacy['childBox.scope']?.keys).toEqual([...OPTIMIZED_KEYS, 'legacy'].sort());
    } finally {
      await release(optimized, reference);
    }
  });

  it('P2 a life-hoisted minimal container is ready after initialize and destroyed after destroy', async () => {
    for (const emitter of ['optimized', 'reference'] as const) {
      for (const name of ['parentBox', 'childBox']) {
        // One module per container: a child initializes its parent, so the two do not share a lifecycle in one run.
        const built = build(SOURCE, { emitter, shared: true });
        try {
          const box = built.box(name);
          expect(own(box, '_state'), `${emitter} ${name}`).toBe('created');
          await Reflect.apply(Reflect.get(box, 'initialize'), box, []);
          expect(own(box, '_state'), `${emitter} ${name}`).toBe('ready');
          await Reflect.apply(Reflect.get(box, 'destroy'), box, []);
          expect(own(box, '_state'), `${emitter} ${name}`).toBe('destroyed');
          expect(own(box, '_closed'), `${emitter} ${name}`).toBe(true);
        } finally {
          await built.close();
        }
      }
    }
  });
});
