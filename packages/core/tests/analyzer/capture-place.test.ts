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
  it('places the listed singleton that stays', () => {
    const partials = `${NEO}export class D { d = 1; dispose() {} }
export class S { s = 1; constructor(d: D) {} }
export class Safe { s = 2; }
export const a = definePartialConfig({ injections: [{ token: D, lifecycle: 'transient' }] });
export const b = definePartialConfig({ expects: [D], injections: [{ token: S }] });
`;
    const container = `${NEO}import { a, b, S, Safe } from './partials.js';
export const one = defineBuilderConfig({ name: 'One', extends: [a, b], injections: [{ token: S, provider: Safe, scoped: true }] });
export const two = defineBuilderConfig({ name: 'Two', extends: [a, b] });
`;
    const root = writeProject({ 'src/partials.ts': partials, 'src/container.ts': container });
    const binding = createClassicBinding(ts);
    const view = binding.openView(binding.resolveProject({ cwd: root }));
    opened.push(view);

    const errors = new Analyzer(view, { root, validation: 'strict' }).extractAllErrors();

    const covered = (text: string, at: SourceOrigin | undefined) => at && text.slice(at.start, at.start + at.length);
    // `One` replaces `S`: only `Two` ends up with the singleton of `b`.
    expect(errors.map(({ code, message, origin, neededBy }) => ({
      code,
      container: /container '(\w+)'/.exec(message)?.[1],
      at: covered(partials, origin),
      neededBy: neededBy?.start,
    }))).toEqual([{
      code: 'NEO_DISPOSABLE_TRANSIENT_CAPTURED',
      container: 'Two',
      at: '{ token: S }',
      neededBy: container.lastIndexOf('[a, b]') + '[a, '.length,
    }]);
  }, 60_000);

  // `extends` of the registry is looked up by name: the other `b`, which `C` does not list, must not be dropped from it.
  it('keeps the capture when another file has a partial of the same name', () => {
    const types = 'export class D { d = 1; dispose() {} }\nexport class S { constructor(readonly d: D) {} }\n';
    const one = `${NEO}import { D, S } from './types.js';
export const b = definePartialConfig({ expects: [D], injections: [{ token: S }] });
export const x = defineBuilderConfig({ name: 'X', extends: [b], injections: [{ token: D }] });
`;
    const two = `${NEO}import { D, S } from './types.js';
export const a = definePartialConfig({ injections: [{ token: D, lifecycle: 'transient' }] });
export const b = definePartialConfig({ expects: [D], injections: [{ token: S }] });
export const c = defineBuilderConfig({ name: 'C', extends: [a, b] });
`;
    const root = writeProject({ 'src/types.ts': types, 'src/one.ts': one, 'src/two.ts': two });
    const binding = createClassicBinding(ts);
    const view = binding.openView(binding.resolveProject({ cwd: root }));
    opened.push(view);

    const errors = new Analyzer(view, { root, validation: 'strict' }).extractAllErrors();

    expect(errors.map(({ code, message }) => ({ code, container: /container '(\w+)'/.exec(message)?.[1] })))
      .toEqual([{ code: 'NEO_DISPOSABLE_TRANSIENT_CAPTURED', container: 'C' }]);
  }, 60_000);

  // The import renames `e` to `z`: its captor must be judged when it replaces a listed one.
  it('judges the captor of a renamed listed partial that replaces a listed one', () => {
    const partials = `${NEO}export class D { d = 1; dispose() {} }
export class S { constructor(readonly d: D) {} }
export const a = definePartialConfig({ injections: [{ token: D, lifecycle: 'transient' }] });
export const b = definePartialConfig({ expects: [D], injections: [{ token: S }] });
export const e = definePartialConfig({ expects: [D], injections: [{ token: S, scoped: true }] });
`;
    const container = `${NEO}import { a, b, e as z } from './partials.js';
export const c = defineBuilderConfig({ name: 'C', extends: [a, b, z] });
`;
    const root = writeProject({ 'src/partials.ts': partials, 'src/container.ts': container });
    const binding = createClassicBinding(ts);
    const view = binding.openView(binding.resolveProject({ cwd: root }));
    opened.push(view);

    const errors = new Analyzer(view, { root, validation: 'strict' }).extractAllErrors();

    const covered = (text: string, at: SourceOrigin | undefined) => at && text.slice(at.start, at.start + at.length);
    expect(errors.map(({ code, message, origin }) => ({
      code,
      container: /container '(\w+)'/.exec(message)?.[1],
      at: covered(partials, origin),
    }))).toEqual([{ code: 'NEO_DISPOSABLE_TRANSIENT_CAPTURED', container: 'C', at: '{ token: S, scoped: true }' }]);
  }, 60_000);

  /** The singletons the check refuses on `C`, which lists `extended` of the partials `imported` under these names. */
  const capturedOfRenamed = (registrations: string, imported: string, extended: string): Array<string | undefined> => {
    const partials = `${NEO}export class D { d = 1; dispose() {} }
export class S { constructor(readonly d: D) {} }
${registrations}
`;
    const container = `${NEO}import { ${imported} } from './partials.js';
export const c = defineBuilderConfig({ name: 'C', extends: [${extended}] });
`;
    const root = writeProject({ 'src/partials.ts': partials, 'src/container.ts': container });
    const binding = createClassicBinding(ts);
    const view = binding.openView(binding.resolveProject({ cwd: root }));
    opened.push(view);
    return new Analyzer(view, { root, validation: 'strict' }).extractAllErrors()
      .map(({ code, origin }) => origin && `${code} ${partials.slice(origin.start, origin.start + origin.length)}`);
  };
  const B = 'export const b = definePartialConfig({ expects: [D], injections: [{ token: S }] });';

  it('refuses a renamed listed captor that replaces nothing', () => {
    const a = "export const a = definePartialConfig({ injections: [{ token: D, lifecycle: 'transient' }] });";
    expect(capturedOfRenamed(`${a}\n${B}`, 'a, b as z', 'a, z')).toEqual(['NEO_DISPOSABLE_TRANSIENT_CAPTURED { token: S }']);
  }, 60_000);

  it('refuses a listed singleton D that a renamed listed partial replaces by a transient', () => {
    const a = 'export const a = definePartialConfig({ injections: [{ token: D }] });';
    const e = "export const e = definePartialConfig({ injections: [{ token: D, lifecycle: 'transient', scoped: true }] });";
    expect(capturedOfRenamed(`${a}\n${B}\n${e}`, 'a, b, e as z', 'a, b, z'))
      .toEqual(['NEO_DISPOSABLE_TRANSIENT_CAPTURED { token: S }']);
  }, 60_000);
});
