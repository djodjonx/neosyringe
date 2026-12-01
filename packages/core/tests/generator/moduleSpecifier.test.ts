import { expect, it } from 'vitest';
import { moduleSpecifier } from '../../src/generator/moduleSpecifier';

it.each([
  ['/project/src', '/project/types.ts', '../types.ts'],
  ['C:\\project\\src', 'C:\\project\\types.ts', '../types.ts'],
  ['C:/project/src', 'C:/project/src/types.ts', './types.ts'],
  ['C:/project/src', 'D:/packages/types.ts', 'D:/packages/types.ts'],
  ['\\\\host\\app\\src', '\\\\host\\types\\entry.ts', '//host/types/entry.ts'],
  ['/project/src', '@acme/types', '@acme/types'],
])('imports %s → %s without inventing a relative path', (from, file, expected) => {
  expect(moduleSpecifier(from, file)).toBe(expected);
});
