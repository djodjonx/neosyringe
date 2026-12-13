import { describe, expect, it } from 'vitest';
import { build, HEAD, type Emitter } from '../helpers/e17-build';

/**
 * A1 (#241, steady `destroy`): `_neoPend` is a member V8 no longer inlines into `_close`, so a call per early slot costs
 * what the slot saves. An early slot whose disposer returns a non-thenable pays no member call: the slot tests the result
 * itself and calls `_neoPend` only for a truthy one. The tests read the emitted text of both emitters, for a sync and an
 * async graph, with the observation off (the observed slot keeps `_neoRest`), as `f-disposal-size.test.ts` does.
 */

const EMITTER_LIST: readonly Emitter[] = ['reference', 'optimized'];

/** One class with `dispose()` (an own slot) and one factory whose value may hold a disposer (a guarded slot). */
function source(async: boolean): string {
  return [
    HEAD,
    'export class Own { dispose(): void {} }',
    'interface Made { dispose(): void }',
    'const made = useInterface<Made>();',
    async ? 'interface Wait { ready: boolean }\nconst wait = useInterface<Wait>();' : '',
    'export const box = defineBuilderConfig({ name: \'Pend\', injections: [',
    '  { token: Own },',
    '  { token: made, useFactory: true, dependencies: [], provider: () => ({ dispose() {} }) },',
    async ? '  { token: wait, useFactory: true, dependencies: [], provider: async () => ({ ready: true }) },' : '',
    '] });',
  ].join('\n');
}

/** The lines of `destroy()` that write one slot. */
function slotLines(text: string): string[] {
  return text.split('\n').filter((line) => line.includes('this._neoTake('));
}

describe('A1 an early slot calls _neoPend only for a truthy result', () => {
  for (const emitter of EMITTER_LIST) {
    for (const timing of ['sync', 'async'] as const) {
      it(`A1 an early slot calls _neoPend only for a truthy result (${emitter}, ${timing} graph)`, () => {
        const text = build(source(timing === 'async'), { emitter }).generated[0] ?? '';
        const lines = slotLines(text);
        // Own slot, guarded factory slot, and in an async graph the guarded slot of the async factory.
        expect(lines.length, 'one slot per service').toBe(timing === 'async' ? 3 : 2);
        for (const line of lines) {
          expect(line, 'the disposer is still called at the slot').toMatch(/\.dispose\(\)|this\._neoDisposer\(/);
          const calls = line.match(/this\._neoPend\(/g)?.length ?? 0;
          expect(calls, `the slot reaches _neoPend once: ${line.trim()}`).toBe(1);
          // `if (<local>) this._neoPend(<local>, ...)`: the same local is tested and handed over.
          const guarded = line.match(/if \((\w+)\)\s*\{?\s*this\._neoPend\(\1,/g)?.length ?? 0;
          expect(guarded, `the call is guarded by its result: ${line.trim()}`).toBe(1);
        }
      });
    }
  }
});
