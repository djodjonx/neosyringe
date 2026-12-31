import * as ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import type { SourceOrigin } from '../../src/analyzer/types';
import { planFileTransform } from '../../src/app/planFileTransform';
import { createClassicBinding } from '../../src/bindings/typescript-classic';
import type { ProgramView } from '../../src/compiler';
import { NEO, removeProjects, writeProject } from '../helpers/unresolvedProject';

// #655: a capture that has a `neededBy` still refuses the build.

const opened: ProgramView[] = [];
afterEach(() => {
  for (const view of opened.splice(0)) view.close();
  removeProjects();
});

describe('the build of a file that extends a partial with a captured singleton', () => {
  it('still refuses the build of a file that extends the captured partial', () => {
    const partials = `${NEO}export class D { d = 1; dispose() {} }
export class S { s = 1; constructor(d: D) {} }
export const a = definePartialConfig({ injections: [{ token: D, lifecycle: 'transient' }] });
export const b = definePartialConfig({ expects: [D], injections: [{ token: S }] });
export const local = defineBuilderConfig({ name: 'Local', extends: [a, b], injections: [] });
`;
    const container = `${NEO}import { b, D } from './partials.js';
export const app = defineBuilderConfig({ name: 'App', extends: [b], injections: [{ token: D }] });
`;
    const root = writeProject({ 'src/partials.ts': partials, 'src/container.ts': container });
    const binding = createClassicBinding(ts);
    const view = binding.openView(binding.resolveProject({ cwd: root }));
    opened.push(view);

    const planned = planFileTransform({
      view,
      file: `${root}/src/container.ts`,
      context: { root, validation: 'strict' },
      options: {
        debugHelpers: false,
        testOverrides: false,
        tsconfig: `${root}/tsconfig.json`,
        dependenciesOf: () => [],
        state: { registeredTokens: new Set(), usedTokens: new Map(), generatedContainerVars: new Set() },
      },
    });

    const covered = (at: SourceOrigin | undefined) => at && partials.slice(at.start, at.start + at.length);
    expect(planned.kind === 'transform' && {
      edits: planned.edits,
      errors: planned.diagnostics.map(({ code, origin, line, character, neededBy }) => ({
        code,
        file: origin.file.slice(root.length + 1),
        line,
        character,
        neededBy: covered(neededBy),
      })),
    }).toEqual({
      edits: [],
      errors: [{
        code: 'NEO_DISPOSABLE_TRANSIENT_CAPTURED',
        file: 'src/partials.ts',
        line: 4,
        character: partials.split('\n')[4].indexOf('{ token: S }'),
        neededBy: 'b',
      }],
    });
  }, 60_000);
});
