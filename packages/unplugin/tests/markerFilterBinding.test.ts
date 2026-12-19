import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import * as context from '@djodjonx/neosyringe-core/context';
import { afterEach, describe, expect, it } from 'vitest';
import { callsCanReachNeoSyringe as callsOnBase, hasNeoSyringeMarkers as markersOnBase } from '../src/markerUtils';

// The base has no binding: these loose types stand in until the commit of the change, which gives the real signatures.
interface SourceFiles {
  read(fileName: string): string | undefined;
  exists(fileName: string): boolean;
}
interface Parsed {
  readonly root: unknown;
}
interface CompilerBinding {
  resolveProject(input: { cwd: string; fallback?: boolean }): unknown;
  parseFile(fileName: string, text: string): Parsed;
}
const callsCanReachNeoSyringe = callsOnBase as unknown as (
  input: string,
  fileName: string,
  options: { binding: CompilerBinding; files: SourceFiles; project: unknown },
) => boolean;
const hasNeoSyringeMarkers = markersOnBase as unknown as (input: string | Parsed, binding?: CompilerBinding) => boolean;

// Acceptance line -> test (`describe::test`):
// A3 marker filter through binding::a file with no marker reads nothing, whatever it holds
// A3 marker filter through binding::a marker file that imports a local module reads it through files
// A3 marker filter through binding::hasNeoSyringeMarkers reads what binding.parseFile gives
// A3 marker filter through binding::hasNeoSyringeMarkers with a text and a binding

const scratch: string[] = [];

afterEach(() => {
  for (const directory of scratch.splice(0)) rmSync(directory, { recursive: true, force: true });
});

function directoryWith(files: Record<string, string>): string {
  const directory = realpathSync(mkdtempSync(path.join(tmpdir(), 'marker-binding-')));
  scratch.push(directory);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(directory, name)), { recursive: true });
    writeFileSync(path.join(directory, name), text);
  }
  return directory;
}

/** The disk, with every call counted. */
function countingFiles(): { files: SourceFiles; reads: string[]; checks: string[] } {
  const reads: string[] = [];
  const checks: string[] = [];
  const files: SourceFiles = {
    read: (fileName: string) => {
      reads.push(fileName);
      return existsSync(fileName) ? readFileSync(fileName, 'utf8') : undefined;
    },
    exists: (fileName: string) => {
      checks.push(fileName);
      return existsSync(fileName) && statSync(fileName).isFile();
    },
  };
  return { files, reads, checks };
}

function bindingOf(): CompilerBinding {
  const picked = (context as unknown as { selectBinding(): { binding: CompilerBinding } | { unsupported: string } }).selectBinding();
  if ('unsupported' in picked) throw new Error(picked.unsupported);
  return picked.binding;
}

const NO_MARKER: Record<string, string> = {
  empty: '',
  'type-only import': "import type { defineBuilderConfig } from '@djodjonx/neosyringe';\nexport type T = typeof defineBuilderConfig;\n",
  'marker in a comment': "// defineBuilderConfig({ name: 'x', injections: [] })\nexport const a = 1;\n",
};

describe('marker filter through binding', () => {
  it.each(Object.keys(NO_MARKER))('a file with no marker reads nothing: %s', (name) => {
    const binding = bindingOf();
    const cwd = directoryWith({ 'main.ts': NO_MARKER[name] ?? '' });
    const { files, reads, checks } = countingFiles();
    const project = binding.resolveProject({ cwd, fallback: true });
    const fileName = path.join(cwd, 'main.ts');
    expect(callsCanReachNeoSyringe(NO_MARKER[name] ?? '', fileName, { binding, files, project })).toBe(false);
    expect([...reads, ...checks]).toEqual([]);
  });

  it('a marker file that imports a local module reads it through files', () => {
    const binding = bindingOf();
    const cwd = directoryWith({
      'main.ts': "import { make } from './barrel';\nexport const container = make({ name: 'x', injections: [] });\n",
      'barrel.ts': "export { defineBuilderConfig as make } from '@djodjonx/neosyringe';\n",
    });
    const { files, reads } = countingFiles();
    const project = binding.resolveProject({ cwd, fallback: true });
    const main = path.join(cwd, 'main.ts');
    const text = readFileSync(main, 'utf8');
    expect(callsCanReachNeoSyringe(text, main, { binding, files, project })).toBe(true);
    expect(reads).toContain(path.join(cwd, 'barrel.ts'));
  });

  it('hasNeoSyringeMarkers reads what binding.parseFile gives', () => {
    const binding = bindingOf();
    const marker = binding.parseFile('marker.ts', "import { defineBuilderConfig } from '@djodjonx/neosyringe';\nexport const c = defineBuilderConfig({ name: 'x', injections: [] });\n");
    expect(hasNeoSyringeMarkers(marker)).toBe(true);
    for (const text of Object.values(NO_MARKER)) {
      expect(hasNeoSyringeMarkers(binding.parseFile('plain.ts', text))).toBe(false);
    }
  });

  it('hasNeoSyringeMarkers with a text and a binding', () => {
    const binding = bindingOf();
    expect(hasNeoSyringeMarkers("import { useProperty } from '@djodjonx/neosyringe';\nexport const p = useProperty('a');\n", binding)).toBe(true);
    expect(hasNeoSyringeMarkers(NO_MARKER['type-only import'] ?? '', binding)).toBe(false);
  });
});
