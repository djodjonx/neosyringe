import { expect, it } from 'vitest';
import { curveOf } from '../src/map/arcs';
import { pageMessage } from '../src/panel/messages';

it('the messages of the page are read, field by field', () => {
  expect(pageMessage({ command: 'ready', more: 1 })).toEqual({ command: 'ready' });
  expect(pageMessage({ command: 'refresh' })).toEqual({ command: 'refresh' });
  expect(pageMessage({ command: 'openFile', path: '/a.ts', start: 0, end: 4 })).toEqual({ command: 'openFile', path: '/a.ts', start: 0, end: 4 });
  expect(pageMessage({ command: 'generated', container: 'c', registration: 'r' })).toEqual({ command: 'generated', container: 'c', registration: 'r' });
  expect(pageMessage({ command: 'selected', container: 'c', registration: 'r', more: 1 })).toEqual({ command: 'selected', container: 'c', registration: 'r' });
  expect(pageMessage({ command: 'selected', container: 'c', registration: 3 })).toEqual({ command: 'selected', container: 'c' });
});

it('an offset that is not one is left out, and an end before the start is the start', () => {
  for (const start of [-1, 1.5, Number.NaN, '3', null]) expect(pageMessage({ command: 'openFile', path: '/a.ts', start, end: 4 })).toEqual({ command: 'openFile', path: '/a.ts' });
  expect(pageMessage({ command: 'openFile', path: '/a.ts', start: 9, end: 4 })).toEqual({ command: 'openFile', path: '/a.ts', start: 9, end: 9 });
});

it('anything else is no message', () => {
  for (const value of [null, undefined, 'ready', 3, [], {}, { command: 'other' }, { command: 'openFile' }, { command: 'openFile', path: 3 }, { command: 'generated', container: 'c' }, { command: 'selected', registration: 'r' }]) {
    expect(pageMessage(value)).toBeUndefined();
  }
});

it('an arc leaves its row and comes to the other one, on its own side', () => {
  const [, right] = /^M100 14C(\d+(?:\.\d+)?) 14 \1 96 103 96$/.exec(curveOf(10, 100, 100, 1)) ?? [];
  expect(Number(right)).toBeGreaterThan(103);
  const [, left] = /^M34 96C(-?\d+(?:\.\d+)?) 96 \1 14 31 14$/.exec(curveOf(100, 10, 34, -1)) ?? [];
  expect(Number(left)).toBeLessThan(31);
  // The widest arc stays in the room the style sheet keeps beside the rows: a cubic goes to 3/4 of its handles.
  const [, far] = /C(\d+(?:\.\d+)?) /.exec(curveOf(0, 5000, 0, 1)) ?? [];
  expect(Number(far) * 0.75).toBeLessThanOrEqual(78);
});
