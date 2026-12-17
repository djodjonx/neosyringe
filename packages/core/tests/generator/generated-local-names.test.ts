import { describe, expect, it } from 'vitest';
import { EMITTERS, HEAD, method, one, withBuilt, type Emitter } from '../helpers/e17-build';

/**
 * Issue #277. A name a user gives to a provider, a class or a const must not change what the generated container does:
 * no local, parameter or catch binding the generator writes may capture an identifier copied from user text. Every test runs
 * the module the plugin would write (the pool seeded from the file, as the session seeds it) on both emitters and both
 * profiles, and reads what a user can observe: the values `resolve` answers.
 */

interface Cell {
  emitter: Emitter;
  minimal: boolean;
}

const CELLS: readonly Cell[] = EMITTERS.flatMap((emitter) => [false, true].map((minimal): Cell => ({ emitter, minimal })));

function label(cell: Cell): string {
  return `${cell.emitter} ${cell.minimal ? 'minimal' : 'full'}`;
}

type Outcome = { value: unknown } | { error: string };

function errorText(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}

/** What `run` answers, or the error it throws: a thrown error is a wrong outcome, not a harness failure. */
function attempt(run: () => unknown): Outcome {
  try {
    return { value: run() };
  } catch (error) {
    return { error: errorText(error) };
  }
}

async function attemptAsync(run: () => Promise<unknown>): Promise<Outcome> {
  try {
    return { value: await run() };
  } catch (error) {
    return { error: errorText(error) };
  }
}

/** The text of one container: `runtime.profile` is written in the source for the minimal cells. */
function container(cell: Cell, name: string, injections: string): string {
  return `export const ${name} = defineBuilderConfig({
  name: '${name}',${cell.minimal ? "\n  runtime: { profile: 'minimal' }," : ''}
  injections: [${injections}],
});`;
}

function read(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;
}

/** The outcome with `key` read from its value: an error stays the error, so a throw is never read as an empty value. */
function field(outcome: Outcome, key: string): Outcome {
  return 'error' in outcome ? outcome : { value: read(outcome.value, key) };
}

function valueOf(outcome: Outcome): unknown {
  return 'error' in outcome ? undefined : outcome.value;
}

describe('generated locals never capture a name of the user', () => {
  it('resolves a const userFactory in 4 cells', async () => {
    for (const cell of CELLS) {
      const source = `${HEAD}
export class Made { constructor(readonly tag: string) {} }
const userFactory = (): Made => new Made('const');
${container(cell, 'box', "{ token: Made, useFactory: true, dependencies: [], provider: userFactory }")}
`;
      await withBuilt(source, { emitter: cell.emitter, shared: true }, (built) => {
        const box = built.box();
        const first = attempt(() => one(box, built.exports.Made));
        expect(field(first, 'tag'), label(cell)).toEqual({ value: 'const' });
        const second = attempt(() => one(box, built.exports.Made));
        expect(second, `${label(cell)} second resolve`).toEqual(first);
        expect(Object.is(valueOf(second), valueOf(first)), `${label(cell)} same instance`).toBe(true);
      });
    }
  });

  it('resolves a function userFactory in 4 cells', async () => {
    for (const cell of CELLS) {
      const source = `${HEAD}
export class Made { constructor(readonly tag: string) {} }
function userFactory(): Made { return new Made('function'); }
${container(cell, 'box', "{ token: Made, useFactory: true, dependencies: [], provider: userFactory }")}
`;
      await withBuilt(source, { emitter: cell.emitter, shared: true }, (built) => {
        const box = built.box();
        const first = attempt(() => one(box, built.exports.Made));
        expect(field(first, 'tag'), label(cell)).toEqual({ value: 'function' });
        const second = attempt(() => one(box, built.exports.Made));
        expect(Object.is(valueOf(second), valueOf(first)), `${label(cell)} same instance`).toBe(true);
      });
    }
  });

  it('resolves an async userFactory in 4 cells', async () => {
    for (const cell of CELLS) {
      const source = `${HEAD}
export class Made { constructor(readonly tag: string) {} }
const userFactory = async (): Promise<Made> => new Made('async');
${container(cell, 'box', "{ token: Made, useFactory: true, dependencies: [], provider: userFactory }")}
`;
      await withBuilt(source, { emitter: cell.emitter, shared: true }, async (built) => {
        const box = built.box();
        const outcome = await attemptAsync(async () => {
          await method(box, 'initialize');
          return read(one(box, built.exports.Made), 'tag');
        });
        expect(outcome, label(cell)).toEqual({ value: 'async' });
      });
    }
  });

  it('an arrow calling userFactory resolves in 4 cells', async () => {
    for (const cell of CELLS) {
      const source = `${HEAD}
export class Made { constructor(readonly tag: string) {} }
const userFactory = (): Made => new Made('inner');
${container(cell, 'box', "{ token: Made, useFactory: true, dependencies: [], provider: () => userFactory() }")}
`;
      await withBuilt(source, { emitter: cell.emitter, shared: true }, (built) => {
        const box = built.box();
        expect(attempt(() => read(one(box, built.exports.Made), 'tag')), label(cell)).toEqual({ value: 'inner' });
      });
    }
  });

  it('classes token and Other resolve to their own instance in 4 cells', async () => {
    for (const cell of CELLS) {
      const source = `${HEAD}
export class token { readonly own = 'token'; }
export class Other { readonly own = 'Other'; }
${container(cell, 'box', '{ token: token }, { token: Other }')}
`;
      await withBuilt(source, { emitter: cell.emitter, shared: true }, (built) => {
        const box = built.box();
        expect(attempt(() => read(one(box, built.exports.Other), 'own')), `${label(cell)} Other`).toEqual({ value: 'Other' });
        expect(attempt(() => read(one(box, built.exports.token), 'own')), `${label(cell)} token`).toEqual({ value: 'token' });
      });
    }
  });

  it('a provider named __neoLease beside const __neoContext resolves in 4 cells', async () => {
    for (const cell of CELLS) {
      const source = `${HEAD}
export class Dep { readonly tag = 'dep'; }
export class Made { constructor(readonly tag: string) {} }
const __neoContext = 'module-context';
const __neoLease = (ctx: { resolve(token: unknown): Dep }): Made => new Made(ctx.resolve(Dep).tag + '|' + __neoContext);
export const consts = (): { context: string; lease: string } => ({ context: __neoContext, lease: typeof __neoLease });
${container(cell, 'box', '{ token: Dep }, { token: Made, useFactory: true, dependencies: [Dep], provider: __neoLease }')}
`;
      await withBuilt(source, { emitter: cell.emitter, shared: true }, (built) => {
        const box = built.box();
        expect(attempt(() => read(one(box, built.exports.Made), 'tag')), label(cell)).toEqual({ value: 'dep|module-context' });
        const consts = built.exports.consts;
        expect(typeof consts === 'function' ? attempt(() => Reflect.apply(consts, undefined, [])) : undefined, `${label(cell)} consts`).toEqual({
          value: { context: 'module-context', lease: 'function' },
        });
      });
    }
  });

  it('a colliding container resolves and its seeded neighbour keeps the literal heads', async () => {
    for (const cell of CELLS) {
      const source = `${HEAD}
export class Made { constructor(readonly tag: string) {} }
export class token { readonly own = 'token'; }
export class Plain { readonly own = 'plain'; }
const userFactory = (): Made => new Made('colliding');
${container(cell, 'colliding', '{ token: token }, { token: Made, useFactory: true, dependencies: [], provider: userFactory }')}
${container(cell, 'neighbour', '{ token: Plain, useFactory: true, dependencies: [], provider: () => new Plain() }')}
`;
      await withBuilt(source, { emitter: cell.emitter, shared: true }, (built) => {
        const colliding = built.box('colliding');
        expect(attempt(() => read(one(colliding, built.exports.Made), 'tag')), `${label(cell)} Made`).toEqual({ value: 'colliding' });
        expect(attempt(() => read(one(colliding, built.exports.token), 'own')), `${label(cell)} token`).toEqual({ value: 'token' });
        expect(attempt(() => read(one(built.box('neighbour'), built.exports.Plain), 'own')), `${label(cell)} Plain`).toEqual({ value: 'plain' });
        // The neighbour never reads `userFactory` or `token`: its generated text keeps the names it has always had.
        const neighbour = built.generated.filter((text) => text.includes('new Plain()'));
        expect(neighbour, `${label(cell)} one text for the neighbour`).toHaveLength(1);
        expect(neighbour[0], `${label(cell)} const userFactory`).toMatch(/const userFactory: /);
        expect(neighbour[0], `${label(cell)} token head`).toMatch(/\(token: unknown\)/);
      });
    }
  });

  describe('classes named instance and result resolve to their own instance', () => {
    // `instance` (optimized, minimal) and `result` (reference, read as `{ all: result }` by a factory, below) are the shapes that
    // fail on the base; every other name of the loop is a guard: the generated local of that name never meets the class.
    const GUARDS = ['instance', 'result', 'key', 'host', 'all', 'target', 'options', 'apply', 'factory', 'entries'];

    it.each(GUARDS)('class %s resolves to its own instance in 4 cells', async (name) => {
      for (const cell of CELLS) {
        const source = `${HEAD}
export class ${name} { readonly own = '${name}'; }
export class Other { readonly own = 'Other'; }
${container(cell, 'box', `{ token: ${name} }, { token: Other }`)}
`;
        await withBuilt(source, { emitter: cell.emitter, shared: true }, async (built) => {
          const box = built.box();
          const outcome = await attemptAsync(async () => {
            await method(box, 'initialize');
            return [read(one(box, built.exports[name]), 'own'), read(one(box, built.exports.Other), 'own')];
          });
          expect(outcome, `${name} ${label(cell)}`).toEqual({ value: [name, 'Other'] });
        });
      }
    });

    // `result` read as `{ all: result }` by a factory: the generated local `result` of the reference emitter met the class.
    it('class result read as { all: result } by a factory resolves to its own instance', async () => {
      for (const cell of CELLS.filter((candidate) => candidate.emitter === 'reference')) {
        const source = `${HEAD}
export class result { readonly own = 'result'; }
export class Host { constructor(readonly items: readonly result[]) {} }
${container(cell, 'box', '{ token: result, provider: result, multi: true }, { token: Host, useFactory: true, dependencies: [{ all: result }], provider: (ctx) => new Host(ctx.resolveAll(result)) }')}
`;
        await withBuilt(source, { emitter: cell.emitter, shared: true }, (built) => {
          const outcome = attempt(() => {
            const items = read(one(built.box(), built.exports.Host), 'items');
            return Array.isArray(items) ? items.map((item) => read(item, 'own')) : items;
          });
          expect(outcome, `result all ${label(cell)}`).toEqual({ value: ['result'] });
        });
      }
    });
  });
});
