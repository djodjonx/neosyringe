import { describe, expect, it } from 'vitest';
import { applyMappedEdits, type MapSource } from '../src/session';
import { foldExtraSources, restoreBundle, restoreFoldedSources, type FoldedModule } from '../src/foldedMap';

/**
 * T23 fold. A Rollup or Vite build keeps ONE source of a transform map, so the plugin folds the sources of a factory copied from
 * another file into source 0, and `generateBundle` moves their segments back to a source of their own. Folding then restoring
 * must give the map that is written without folding, whatever the line ends, the width of a character or the number of copies.
 */

interface Case {
  name: string;
  code: string;
  extras: MapSource[];
  /** Which extra each copy comes from, and the range of its text that is copied (found by `needle`). */
  copies: { extra: number; needle: string }[];
}

const MARK = '/*MARK*/';

function editsOf(code: string, extras: readonly MapSource[], copies: Case['copies']): { start: number; end: number; text: string; copies: { gen: number; orig: number; length: number; source: number }[] }[] {
  const at = code.indexOf(MARK);
  if (at < 0) throw new Error('no mark in the code');
  let text = '';
  const copied: { gen: number; orig: number; length: number; source: number }[] = [];
  for (const copy of copies) {
    const extra = extras[copy.extra];
    if (!extra) throw new Error(`no extra ${copy.extra}`);
    const orig = extra.text.indexOf(copy.needle);
    if (orig < 0) throw new Error(`no ${copy.needle} in the extra`);
    text += '(';
    copied.push({ gen: text.length, orig, length: copy.needle.length, source: copy.extra + 1 });
    text += `${copy.needle})`;
  }
  return [{ start: at, end: at + MARK.length, text, copies: copied }];
}

const CASES: Case[] = [
  {
    name: 'LF, one foreign file',
    code: 'const a = 1;\n/*MARK*/\nconst b = 2;\n',
    extras: [{ name: '/p/part.ts', text: 'export const part = 1;\nexport const factory = () => { throw new Error("x"); };\n' }],
    copies: [{ extra: 0, needle: 'factory = () => { throw new Error("x"); }' }],
  },
  {
    name: 'CRLF in the file and in the foreign file',
    code: 'const a = 1;\r\n/*MARK*/\r\nconst b = 2;\r\n',
    extras: [{ name: '/p/part.ts', text: 'line one\r\nline two\r\nconst crlfFactory = () => 2;\r\n' }],
    copies: [{ extra: 0, needle: 'crlfFactory = () => 2' }],
  },
  {
    name: 'a lone CR in the file and in the foreign file, and a file that ends with a lone CR',
    code: 'const a = 1;\r/*MARK*/\rconst b = 2;\r',
    extras: [{ name: '/p/part.ts', text: 'old mac line\rconst crFactory = () => 3;\rend\r' }],
    copies: [{ extra: 0, needle: 'crFactory = () => 3' }],
  },
  {
    name: 'an emoji before the copy: columns are UTF-16 units',
    code: "const a = '😀😀';\n/*MARK*/\nconst b = 2;\n",
    extras: [{ name: '/p/part.ts', text: "const smile = '😀'; const emojiFactory = () => '😀';\n" }],
    copies: [{ extra: 0, needle: "emojiFactory = () => '😀'" }],
  },
  {
    name: 'a factory copied twice from the same foreign file',
    code: 'const a = 1;\n/*MARK*/\nconst b = 2;\n',
    extras: [{ name: '/p/part.ts', text: 'export const twice = () => 4;\n' }],
    copies: [{ extra: 0, needle: 'twice = () => 4' }, { extra: 0, needle: 'twice = () => 4' }],
  },
  {
    name: 'two foreign files',
    code: 'const a = 1;\n/*MARK*/\nconst b = 2;\n',
    extras: [
      { name: '/p/left.ts', text: 'export const left = () => 5;\nexport const leftTwo = () => 6;\n' },
      { name: '/p/right.ts', text: '\nexport const right = () => 7;' },
    ],
    copies: [{ extra: 0, needle: 'leftTwo = () => 6' }, { extra: 1, needle: 'right = () => 7' }],
  },
  {
    name: 'no final newline, in the file and in the foreign file',
    code: 'const a = 1;\n/*MARK*/',
    extras: [{ name: '/p/part.ts', text: 'export const last = () => 8' }],
    copies: [{ extra: 0, needle: 'last = () => 8' }],
  },
];

describe('T23 foldedMap: fold then restore gives the map written without folding', () => {
  for (const scenario of CASES) {
    it(`T23-fold ${scenario.name}`, () => {
      const edits = editsOf(scenario.code, scenario.extras, scenario.copies);
      const plain = applyMappedEdits(scenario.code, edits, '/p/app.ts', scenario.extras);
      const folded = applyMappedEdits(scenario.code, edits, '/p/app.ts', scenario.extras, { fold: true });

      expect(folded.code).toBe(plain.code);
      expect(folded.map.sources).toEqual(['/p/app.ts']);
      expect(folded.map.mappings, 'the extras are folded into source 0').not.toBe(plain.map.mappings);
      if (!folded.folded) throw new Error('no layout');

      const restored = restoreFoldedSources(folded.map, 0, folded.folded, scenario.extras.map((extra) => extra.name));
      expect(restored.sources).toEqual(plain.map.sources);
      expect(restored.mappings).toBe(plain.map.mappings);
      expect(restored.sourcesContent).toEqual(plain.map.sourcesContent);
    });
  }

  it('T23-fold the extras start on the lines after the file, whatever the line ends', () => {
    const layout = foldExtraSources('a\r\nb\rc d', [{ name: 'x', text: 'one\ntwo' }, { name: 'y', text: 'three' }]).layout;
    // `a`, `b`, `c`, `d` are 4 lines. The extras start at line 4 and at line 4 + 2.
    expect(layout.extras.map((extra) => [extra.firstLine, extra.lines])).toEqual([[4, 2], [6, 1]]);
  });

  it('T23-fold a file with no foreign source is not folded', () => {
    const result = applyMappedEdits('const a = 1;\n', [{ start: 0, end: 5, text: 'let' }], '/p/app.ts', [], { fold: true });
    expect(result.folded).toBeUndefined();
    expect(result.map.sources).toEqual(['/p/app.ts']);
  });
});

describe('T23 foldedMap: the chunk of a bundle', () => {
  const part = { name: '/p/part.ts', text: 'export const boom = () => { throw new Error("boom"); };\n' };
  const code = 'const a = 1;\n/*MARK*/\n';
  const edits = editsOf(code, [part], [{ extra: 0, needle: 'boom = () => { throw new Error("boom"); }' }]);
  const folded = applyMappedEdits(code, edits, '/p/app.ts', [part], { fold: true });
  const plain = applyMappedEdits(code, edits, '/p/app.ts', [part]);
  const module: FoldedModule = { id: '/p/app.ts', layout: folded.folded ?? { code, extras: [] } };

  function bundleOf(
    sources: (string | null)[],
    content: (string | null)[] | undefined,
    inline: boolean,
    mapName = 'app.js.map',
  ): Record<string, { type: string; fileName: string; code?: string; map?: unknown; source?: string; sourcemapFileName?: string | null }> {
    const map = { version: 3, file: 'app.js', sources, sourcesContent: content, names: [], mappings: folded.map.mappings };
    const comment = `//# sourceMappingURL=data:application/json;charset=utf-8;base64,${Buffer.from(JSON.stringify(map)).toString('base64')}`;
    return {
      'app.js': { type: 'chunk', fileName: 'app.js', code: inline ? `${folded.code}\n${comment}` : folded.code, map, sourcemapFileName: mapName },
      [mapName]: { type: 'asset', fileName: mapName, source: JSON.stringify(map) },
    };
  }

  it('T23-fold the chunk map, the .map file and the inline comment all name the foreign file', () => {
    const bundle = bundleOf(['../../p/app.ts'], [code], true);
    restoreBundle(new Map([[module.id, module]]), { dir: '/out/dist' }, bundle);
    const chunk = bundle['app.js'];
    const asset = bundle['app.js.map'];
    if (!chunk || !asset || typeof chunk.code !== 'string' || typeof asset.source !== 'string') throw new Error('bundle');
    const map = JSON.parse(JSON.stringify(chunk.map)) as { sources: string[]; sourcesContent: string[]; mappings: string };
    expect(map.sources).toEqual(['../../p/app.ts', '../../p/part.ts']);
    expect(map.sourcesContent).toEqual([code, part.text]);
    expect(map.mappings).toBe(plain.map.mappings);
    expect(asset.source).toBe(JSON.stringify(chunk.map));
    const inline = /base64,([A-Za-z0-9+/=]+)/.exec(chunk.code)?.[1] ?? '';
    expect(Buffer.from(inline, 'base64').toString('utf8')).toBe(JSON.stringify(chunk.map));
  });

  it('T23-fold-names the .map asset that the chunk names (output.sourcemapFileNames) is restored, not the file `<chunk>.map`', () => {
    const bundle = bundleOf(['../../p/app.ts'], [code], false, 'maps/app.js.map');
    restoreBundle(new Map([[module.id, module]]), { dir: '/out/dist' }, bundle);
    const chunk = bundle['app.js'];
    const asset = bundle['maps/app.js.map'];
    if (!chunk || !asset || typeof asset.source !== 'string') throw new Error('bundle');
    expect(JSON.parse(asset.source).mappings).toBe(plain.map.mappings);
    expect(asset.source).toBe(JSON.stringify(chunk.map));
  });

  it('T23-fold a map that hides the path and the text of the source is left as it is', () => {
    const bundle = bundleOf(['hidden'], undefined, false);
    restoreBundle(new Map([[module.id, module]]), { dir: '/out/dist' }, bundle);
    const chunk = bundle['app.js'];
    if (!chunk) throw new Error('bundle');
    expect(chunk.map).toMatchObject({ sources: ['hidden'], mappings: folded.map.mappings });
  });

  it('T23-fold a source that matches by its text when its path was rewritten', () => {
    const bundle = bundleOf(['renamed'], [code], false);
    restoreBundle(new Map([[module.id, module]]), { dir: '/out/dist' }, bundle);
    const chunk = bundle['app.js'];
    if (!chunk) throw new Error('bundle');
    expect(chunk.map).toMatchObject({ sources: ['renamed', 'part.ts'], mappings: plain.map.mappings });
  });

  it('T23-fold a foreign file that is already a source of the bundle keeps that source and adds none', () => {
    const bundle = bundleOf(['../../p/app.ts', '../../p/part.ts'], [code, part.text], false);
    restoreBundle(new Map([[module.id, module]]), { dir: '/out/dist' }, bundle);
    const chunk = bundle['app.js'];
    if (!chunk) throw new Error('bundle');
    expect(chunk.map).toMatchObject({ sources: ['../../p/app.ts', '../../p/part.ts'], mappings: plain.map.mappings });
  });
});
