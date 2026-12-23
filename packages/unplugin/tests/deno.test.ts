import { expect, it } from 'vitest';
import { classifyWatchChange, isEnvironmentFile } from '../src/invalidation';

/** The files of a Deno project whose edit changes how every import resolves. */
it('environment files', () => {
  const files = ['/app/deno.json', '/app/deno.jsonc', '/app/deno.lock', 'C:\\app\\deno.json'];

  expect(files.map((file) => isEnvironmentFile(file))).toEqual([true, true, true, true]);
  expect(['/app/deno.ts', '/app/mydeno.json', '/app/deno.json.bak'].map((file) => isEnvironmentFile(file))).toEqual([false, false, false]);
  expect(classifyWatchChange('/app/deno.lock', 'update', { known: () => true })).toEqual({ kind: 'environment', reason: 'config' });
});
