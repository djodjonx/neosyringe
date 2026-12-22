import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { build, bunSandbox, project, releaseBun, run, type BunSandbox } from './project';

const TIMEOUT = 300_000;

/** A container with one class: the program prints `said`. */
const app = (said: string): string => `import { defineBuilderConfig } from '@djodjonx/neosyringe';
class Greeter { greet() { return '${said}'; } }
export const container = defineBuilderConfig({ name: 'App', injections: [{ token: Greeter }] });
console.log(container.resolve(Greeter).greet());
`;

const MISSING = `import { defineBuilderConfig } from '@djodjonx/neosyringe';
class Ghost {}
class Service { constructor(public ghost: Ghost) {} }
export const container = defineBuilderConfig({ name: 'App', injections: [{ token: Service }] });
`;

let made: BunSandbox | undefined;

beforeAll(() => {
  made = bunSandbox();
}, TIMEOUT);

afterAll(() => releaseBun(made));

function sandbox(): BunSandbox {
  if (made === undefined) throw new Error('no sandbox');
  return made;
}

describe('Bun.build finds the project', () => {
  it('a build from the parent finds the tsconfig', () => {
    const directory = project(sandbox(), 'parent', { 'src/main.ts': app('parent') });
    const parent = path.dirname(directory);

    const [built] = build(sandbox(), parent, [{ entrypoints: ['parent/src/main.ts'], outdir: 'parent/out' }]);

    expect(built).toEqual({ success: true, message: '' });
    expect(run(sandbox(), path.join(directory, 'out/main.js')).stdout).toBe('parent\n');
  }, TIMEOUT);

  it('a build from the parent with root set', () => {
    const directory = project(sandbox(), 'rooted', { 'main.ts': app('rooted') });
    const parent = path.dirname(directory);

    const [built] = build(sandbox(), parent, [{ entrypoints: ['rooted/main.ts'], root: 'rooted', outdir: 'rooted/out' }]);

    expect(built).toEqual({ success: true, message: '' });
    expect(run(sandbox(), path.join(directory, 'out/main.js')).stdout).toBe('rooted\n');
  }, TIMEOUT);

  it('two projects from one cwd', () => {
    const first = project(sandbox(), 'first', { 'main.ts': app('first') });
    const second = project(sandbox(), 'second', { 'main.ts': app('second') });

    const built = build(sandbox(), path.dirname(first), [
      { entrypoints: ['first/main.ts'], outdir: 'first/out' },
      { entrypoints: ['second/main.ts'], outdir: 'second/out' },
    ]);

    expect(built).toEqual([{ success: true, message: '' }, { success: true, message: '' }]);
    expect(run(sandbox(), path.join(first, 'out/main.js')).stdout).toBe('first\n');
    expect(run(sandbox(), path.join(second, 'out/main.js')).stdout).toBe('second\n');
  }, TIMEOUT);

  it('a failed build between two good ones on one plugin', () => {
    const good = project(sandbox(), 'good', { 'main.ts': app('good') });
    project(sandbox(), 'bad', { 'main.ts': MISSING });

    const [before, failed, after] = build(sandbox(), path.dirname(good), [
      { entrypoints: ['good/main.ts'], outdir: 'good/before' },
      { entrypoints: ['bad/main.ts'], outdir: 'bad/out' },
      { entrypoints: ['good/main.ts'], outdir: 'good/after' },
    ]);

    expect(before).toEqual({ success: true, message: '' });
    expect(failed?.success).toBe(false);
    expect(failed?.message).toContain('NEO_MISSING_PROVIDER');
    expect(after).toEqual({ success: true, message: '' });
    expect(run(sandbox(), path.join(good, 'after/main.js')).stdout).toBe('good\n');
  }, TIMEOUT);
});
