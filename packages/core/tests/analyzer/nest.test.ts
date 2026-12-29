import { describe, expect, it } from 'vitest';
import { Analyzer } from '../../src/analyzer/index';
import { analysisContext } from '../helpers/analysisContext';
import { createVirtualProgram } from '../helpers/createVirtualProgram';

// #629, #628, A6: the walk of the partials ends, and a partial reached by two routes is read once.

const HEAD = `import { defineBuilderConfig, definePartialConfig } from '@djodjonx/neosyringe';
function defineBuilderConfig(c: any): any { return c; }
function definePartialConfig(c: any): any { return c; }
class A { a = 1; }
class B { b = 1; }
`;

function check(body: string): string[] {
  const program = createVirtualProgram('nest.ts', `${HEAD}${body}\n`);
  return new Analyzer(program, analysisContext()).extractAllErrors().map((error) => error.message);
}

describe('partials at every depth', () => {
  it('mutual end', () => {
    expect(check(`
const p1: any = definePartialConfig({ extends: [p2], injections: [] });
const p2: any = definePartialConfig({ extends: [p1], injections: [{ token: A }] });
const c = defineBuilderConfig({ name: 'c', extends: [p1], injections: [] });
c.resolve(A);
`)).toEqual([]);
  });

  it('reached twice', () => {
    expect(check(`
const p0 = definePartialConfig({ expects: [B], injections: [] });
const p1 = definePartialConfig({ extends: [p0], injections: [] });
const p2 = definePartialConfig({ extends: [p0], injections: [] });
const c = defineBuilderConfig({ name: 'c', extends: [p1, p2], injections: [] });
`)).toEqual(["Missing token: 'B' is declared in 'p0.expects' but is not provided by this builder or its parent container."]);
  });
});
