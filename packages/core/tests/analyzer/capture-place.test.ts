import * as ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import { Analyzer } from '../../src/analyzer/index';
import type { SourceOrigin } from '../../src/analyzer/types';
import { createClassicBinding } from '../../src/bindings/typescript-classic';
import type { ProgramView } from '../../src/compiler';
import { NEO, removeProjects, writeProject } from '../helpers/unresolvedProject';

// #655: what brings a captured singleton into a container.

const opened: ProgramView[] = [];
afterEach(() => {
  for (const view of opened.splice(0)) view.close();
  removeProjects();
});

describe('the place of a captured transient', () => {
  it('places a listed singleton that scoped true replaces', () => {
    const partials = `${NEO}export class D { d = 1; dispose() {} }
export class S { s = 1; constructor(d: D) {} }
export class Safe { s = 2; }
export const a = definePartialConfig({ injections: [{ token: D, lifecycle: 'transient' }] });
export const b = definePartialConfig({ expects: [D], injections: [{ token: S }] });
`;
    const container = `${NEO}import { a, b, S, Safe } from './partials.js';
export const one = defineBuilderConfig({ name: 'One', extends: [a, b], injections: [{ token: S, provider: Safe, scoped: true }] });
`;
    const root = writeProject({ 'src/partials.ts': partials, 'src/container.ts': container });
    const binding = createClassicBinding(ts);
    const view = binding.openView(binding.resolveProject({ cwd: root }));
    opened.push(view);

    const errors = new Analyzer(view, { root, validation: 'strict' }).extractAllErrors();

    const covered = (text: string, at: SourceOrigin | undefined) => at && text.slice(at.start, at.start + at.length);
    expect(errors.map(({ code, origin, neededBy }) => ({ code, at: covered(partials, origin), neededBy: covered(container, neededBy) })))
      .toEqual([{ code: 'NEO_DISPOSABLE_TRANSIENT_CAPTURED', at: '{ token: S }', neededBy: 'b' }]);
  }, 60_000);
});
