import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { diskFiles, selectBinding, type CompilerBinding } from '@djodjonx/neosyringe-core/context';
import { afterEach, describe, expect, it } from 'vitest';
import { callsCanReachNeoSyringe, type FilterMemo } from '../src/markerUtils';

// Acceptance line -> test (`describe::test`):
// A9 a kept resolution::unobserved resolution not reused

const scratch: string[] = [];

afterEach(() => {
  for (const directory of scratch.splice(0)) rmSync(directory, { recursive: true, force: true });
});

function bindingOf(): CompilerBinding {
  const picked = selectBinding();
  if ('unsupported' in picked) throw new Error(picked.unsupported);
  return picked.binding;
}

describe('a kept resolution', () => {
  it('unobserved resolution not reused', () => {
    const cwd = realpathSync(mkdtempSync(path.join(tmpdir(), 'filter-resolution-')));
    scratch.push(cwd);
    mkdirSync(cwd, { recursive: true });
    writeFileSync(path.join(cwd, 'main.ts'), "import { make } from './barrel';\nexport const container = make({ injections: [] });\n");
    writeFileSync(path.join(cwd, 'barrel.ts'), "export { defineBuilderConfig as make } from '@djodjonx/neosyringe';\n");
    const main = path.join(cwd, 'main.ts');
    const real = bindingOf();
    const project = real.resolveProject({ cwd, fallback: true });

    /** Two filter calls with one memo: how often the binding was asked, and what each call answered. */
    const twice = (resolveModule: CompilerBinding['resolveModule']) => {
      let asked = 0;
      const binding: CompilerBinding = {
        ...real,
        resolveModule: (...args) => {
          asked += 1;
          return resolveModule(...args);
        },
      };
      const memo: FilterMemo = { entries: new Map() };
      const call = (): boolean => callsCanReachNeoSyringe(readFileSync(main, 'utf8'), main, { binding, files: diskFiles, project, memo });
      return { answers: [call(), call()], asked };
    };

    // A resolution that never looked at `files` (a Deno project reads its own graph) cannot be checked again.
    const unobserved = twice((specifier, from, options) => real.resolveModule(specifier, from, options));
    const observed = twice((...args) => real.resolveModule(...args));
    expect({ unobserved, observed }).toEqual({ unobserved: { answers: [true, true], asked: 2 }, observed: { answers: [true, true], asked: 1 } });
  });
});
