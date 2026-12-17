import { describe, expect, it } from 'vitest';
import { emitDispatchField, type DispatchEntry } from '../../src/generator/dispatchEmitter';

/**
 * T291 fill prototype. A body that holds rows reads `Class.prototype` once into `__neoP`, and each row is
 * `__neoTable.set(key, __neoP.accessor);`. A body without rows declares no `__neoP`.
 */

const PROTOTYPE = 'Container.prototype';

function entriesOf(count: number): DispatchEntry[] {
  return Array.from({ length: count }, (_, index) => ({ keyExpression: `Token${index}`, accessor: `_get_${index}` }));
}

/** The members of the emitted text, split at each `private static`: the field, the `Table` method, the `Fill<n>` methods. */
function bodiesOf(text: string): string[] {
  return text.split(/\n  (?=private static )/);
}

function bodyNamed(text: string, name: string): string {
  const body = bodiesOf(text).find((member) => member.startsWith(`private static ${name}(`));
  if (body === undefined) throw new Error(`no body ${name}`);
  return body;
}

function countOf(text: string, needle: string): number {
  return text.split(needle).length - 1;
}

describe('T291 fill bodies read the prototype once', () => {
  it('a table of 300 rows reads the prototype once per fill body and none in the table body', () => {
    const text = emitDispatchField('Container', '__neoDispatch', entriesOf(300));
    expect(countOf(text, PROTOTYPE), 'three fill bodies of 128, 128 and 44 rows').toBe(3);
    expect(countOf(bodyNamed(text, '__neoDispatchTable'), PROTOTYPE), 'the table body only calls the fill members').toBe(0);
    for (const index of [0, 1, 2]) {
      expect(countOf(bodyNamed(text, `__neoDispatchFill${index}`), PROTOTYPE), `Fill${index}`).toBe(1);
    }
  });

  it('a table of 129 rows reads the prototype twice and none in the table body', () => {
    const text = emitDispatchField('Container', '__neoDispatch', entriesOf(129));
    expect(countOf(text, PROTOTYPE)).toBe(2);
    expect(countOf(bodyNamed(text, '__neoDispatchTable'), PROTOTYPE)).toBe(0);
    expect(countOf(bodyNamed(text, '__neoDispatchFill1'), PROTOTYPE), 'the second body holds one row').toBe(1);
  });

  it('each row sets the key to the accessor read from the shared prototype', () => {
    const text = emitDispatchField('Container', '__neoDispatch', entriesOf(3), 'list');
    expect(text).toContain(`const __neoP = ${PROTOTYPE};`);
    expect(text).toContain('__neoTable.set(Token0, __neoP._get_0);');
    expect(text).toContain('__neoTable.set(Token2, __neoP._get_2);');
    expect(text).not.toContain(`${PROTOTYPE}._get_`);
  });

  it('a table of 128 rows reads the prototype once', () => {
    const text = emitDispatchField('Container', '__neoDispatch', entriesOf(128));
    expect(countOf(text, PROTOTYPE)).toBe(1);
    expect(countOf(bodyNamed(text, '__neoDispatchTable'), PROTOTYPE), 'one body, the table body').toBe(1);
    expect(countOf(text, '__neoTable.set('), 'every row is kept').toBe(128);
  });
});
