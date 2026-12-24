import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Acceptance line -> test:
// A7 module id functions keep today's values
// The expected rows were taken from `src/session.ts` on 2c1e1100f.

type Session = typeof import('../src/session');
const module = fileURLToPath(new URL('../src/moduleId.ts', import.meta.url));

describe('moduleId', () => {
  it("module id functions keep today's values", async () => {
    expect(existsSync(module), 'src/moduleId.ts exists').toBe(true);
    const { isContentQuery, moduleExtension, normalizeModuleId, plainJavaScriptExtension, programFileName, refusedScriptExtension, shouldTransformId } =
      (await import(module)) as Session;
    // id, normalizeModuleId, isContentQuery, programFileName, moduleExtension, shouldTransformId
    const rows: [string, string, boolean, string, string, boolean][] = [
      ['a.ts?v=1#h', 'a.ts', false, 'a.ts', '.ts', true],
      ['a.ts?raw', 'a.ts', true, 'a.ts', '.ts', false],
      ['\0virtual:x.ts', '\0virtual:x.ts', false, '\0virtual:x.ts', '.ts', true],
      ['virtual:mod', 'virtual:mod', false, 'virtual:mod', '', false],
      ['types.d.ts', 'types.d.ts', false, 'types.d.ts', '.ts', true],
      ['data.json', 'data.json', false, 'data.json', '.json', false],
      ['', '', false, '', '', false],
      ['App.vue?lang.ts', 'App.vue', false, 'App.vue?lang.ts', '.ts', true],
      ['a.mts', 'a.mts', false, 'a.mts', '.mts', true],
      ['a.js', 'a.js', false, 'a.js', '.js', true],
      ['C:\\p\\a.tsx', 'C:/p/a.tsx', false, 'C:/p/a.tsx', '.tsx', true],
    ];
    const actual = rows.map(([id]) => [id, normalizeModuleId(id), isContentQuery(id), programFileName(id), moduleExtension(id), shouldTransformId(id)]);
    expect(actual).toEqual(rows);

    expect(['.js', '.mts', '.ts', ''].map((e) => [e, plainJavaScriptExtension(e), refusedScriptExtension(e)])).toEqual([
      ['.js', true, true],
      ['.mts', false, true],
      ['.ts', false, false],
      ['', false, false],
    ]);
  });

  it('a raw Vue component id is taken', async () => {
    const { shouldTransformId } = (await import(module)) as Session;
    const ids = [
      '/src/App.vue',
      '/src/App.vue?raw',
      '/src/App.vue?vue&type=style&index=0&lang.css',
      '/src/App.vue?vue&type=template&lang.js',
      '/src/App.vue?vue&type=script&setup=true&lang.js',
      '/src/App.vue?lang.ts',
    ];
    expect(ids.map((id) => [id, shouldTransformId(id)])).toEqual(ids.map((id, index) => [id, index === 0 || index === 5]));
  });
});
