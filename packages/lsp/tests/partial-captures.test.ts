import * as ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import { NEO, removeProjects, writeProject } from '../../core/tests/helpers/unresolvedProject';
import init from '../src/index';

// #655: where the editor draws a captured transient when the singleton is in another file.

afterEach(removeProjects);

const PARTIALS = `${NEO}export class D { d = 1; dispose() {} }
export class S { s = 1; constructor(d: D) {} }
export const a = definePartialConfig({ injections: [{ token: D, lifecycle: 'transient' }] });
export const b = definePartialConfig({ expects: [D], injections: [{ token: S }] });
`;

function serviceOf(root: string, names: readonly string[]): ts.LanguageService {
  const files = names.map((name) => `${root}/${name}`);
  const read = ts.readConfigFile(`${root}/tsconfig.json`, ts.sys.readFile);
  const options = ts.parseJsonConfigFileContent(read.config, ts.sys, root).options;
  const host: ts.LanguageServiceHost = {
    getScriptFileNames: () => files,
    getScriptVersion: () => '0',
    getScriptSnapshot: (name) => {
      const content = ts.sys.readFile(name);
      return content === undefined ? undefined : ts.ScriptSnapshot.fromString(content);
    },
    getCurrentDirectory: () => root,
    getCompilationSettings: () => options,
    getDefaultLibFileName: (settings) => ts.getDefaultLibFilePath(settings),
    fileExists: (name) => ts.sys.fileExists(name),
    readFile: (name) => ts.sys.readFile(name),
    readDirectory: (dir, extensions, exclude, include, depth) => ts.sys.readDirectory(dir, extensions, exclude, include, depth),
    directoryExists: (dir) => ts.sys.directoryExists(dir),
    getDirectories: (dir) => ts.sys.getDirectories(dir),
  };
  return ts.createLanguageService(host, ts.createDocumentRegistry());
}

/** Each NeoSyringe diagnostic of one file: its message, the text it covers, and where its related lines point. */
function shown(service: ts.LanguageService, file: string): unknown[] {
  return service.getSemanticDiagnostics(file)
    .filter((diagnostic) => String(diagnostic.messageText).startsWith('[NeoSyringe]'))
    .map((diagnostic) => ({
      message: diagnostic.messageText,
      text: diagnostic.file!.text.slice(diagnostic.start, diagnostic.start! + diagnostic.length!),
      line: diagnostic.file!.getLineAndCharacterOfPosition(diagnostic.start!).line + 1,
      related: (diagnostic.relatedInformation ?? []).filter((info) => info.file !== diagnostic.file).map((info) => ({
        file: info.file!.fileName.slice(info.file!.fileName.lastIndexOf('/') + 1),
        text: info.file!.text.slice(info.start, info.start! + info.length!),
        line: info.file!.getLineAndCharacterOfPosition(info.start!).line + 1,
        message: info.messageText,
      })),
    }));
}

/** The editor on a project of these files: what it shows in one of them. */
function editorOf(files: Readonly<Record<string, string>>): (name: string) => unknown[] {
  const root = writeProject(Object.fromEntries(Object.entries(files).map(([name, text]) => [`src/${name}`, text])));
  const plugin = init({ typescript: ts });
  const names = Object.keys(files).map((name) => `src/${name}`);
  const service = plugin.create({ languageService: serviceOf(root, names), project: { getCurrentDirectory: () => root } });
  return (name) => shown(service, `${root}/src/${name}`);
}

const message = (container: string, singleton = 'S'): string =>
  `[NeoSyringe] NEO_DISPOSABLE_TRANSIENT_CAPTURED: container '${container}' singleton '${singleton}' captures disposable transient 'D'. `
  + 'A transient is owned by the caller and is never closed by the container. Register it as a singleton, or construct it inside '
  + "the singleton and close it from that service's own dispose.";

const here = (file: string, token: string, line: number) =>
  ({ file, text: `{ token: ${token} }`, line, message: 'The singleton is registered here.' });

describe('captures of a partial of another file in the editor', () => {
  it('covers the extends element that brings the singleton', () => {
    const show = editorOf({
      'partials.ts': PARTIALS,
      'container.ts': `${NEO}import { a, b } from './partials.js';
export const one = defineBuilderConfig({ name: 'One', extends: [a, b], injections: [] });
`,
    });

    expect(show('container.ts')).toEqual([{ message: message('One'), text: 'b', line: 3, related: [here('partials.ts', 'S', 5)] }]);
  }, 60_000);

  it('shows one capture in the file of the partials for two containers', () => {
    const show = editorOf({
      'partials.ts': PARTIALS,
      'container.ts': `${NEO}import { a, b } from './partials.js';
export const one = defineBuilderConfig({ name: 'One', extends: [a, b], injections: [] });
export const two = defineBuilderConfig({ name: 'Two', extends: [a, b], injections: [] });
`,
    });

    expect(show('partials.ts')).toEqual([{ message: message('One'), text: '{ token: S }', line: 5, related: [] }]);
  }, 60_000);

  it('shows one capture when the partial reports it too', () => {
    const show = editorOf({
      'partials.ts': `${NEO}export class D { d = 1; dispose() {} }
export class S { s = 1; constructor(d: D) {} }
export const b = definePartialConfig({ injections: [{ token: D, lifecycle: 'transient' }, { token: S }] });
`,
      'container.ts': `${NEO}import { b } from './partials.js';
export const one = defineBuilderConfig({ name: 'One', extends: [b], injections: [] });
`,
    });

    expect({ partials: show('partials.ts'), container: show('container.ts') }).toEqual({
      partials: [{ message: message('b'), text: '{ token: S }', line: 4, related: [] }],
      container: [{ message: message('One'), text: 'b', line: 3, related: [here('partials.ts', 'S', 4)] }],
    });
  }, 60_000);

  it('places a capture of a nested partial in both files', () => {
    const show = editorOf({
      'partials.ts': `${PARTIALS}export const outer = definePartialConfig({ extends: [b], injections: [] });
`,
      'container.ts': `${NEO}import { a, outer } from './partials.js';
export const one = defineBuilderConfig({ name: 'One', extends: [a, outer], injections: [] });
`,
    });

    expect({ partials: show('partials.ts'), container: show('container.ts') }).toEqual({
      partials: [{ message: message('One'), text: '{ token: S }', line: 5, related: [] }],
      container: [{ message: message('One'), text: 'outer', line: 3, related: [here('partials.ts', 'S', 5)] }],
    });
  }, 60_000);

  it('keeps the place of a singleton written in the file of the container', () => {
    const show = editorOf({
      'partials.ts': `${NEO}export class D { d = 1; dispose() {} }
export const a = definePartialConfig({ injections: [{ token: D, lifecycle: 'transient' }] });
`,
      'far.ts': `${NEO}import { D } from './partials.js';
export class S3 { s = 3; constructor(d: D) {} }
export const far = definePartialConfig({ expects: [D], injections: [{ token: S3 }] });
`,
      'container.ts': `${NEO}import { a, D } from './partials.js';
import { far } from './far.js';
export class S1 { s = 1; constructor(d: D) {} }
export class S2 { s = 2; constructor(d: D) {} }
export const local = definePartialConfig({ expects: [D], injections: [{ token: S2 }] });
export const one = defineBuilderConfig({ name: 'One', extends: [a], injections: [{ token: S1 }] });
export const two = defineBuilderConfig({ name: 'Two', extends: [a, local], injections: [] });
export const three = defineBuilderConfig({ name: 'Three', extends: [a, far], injections: [] });
`,
    });

    expect({ partials: show('partials.ts'), container: show('container.ts') }).toEqual({
      partials: [],
      container: [
        { message: message('One', 'S1'), text: '{ token: S1 }', line: 7, related: [] },
        { message: message('Two', 'S2'), text: '{ token: S2 }', line: 6, related: [] },
        { message: message('Three', 'S3'), text: 'far', line: 9, related: [here('far.ts', 'S3', 4)] },
      ],
    });
  }, 60_000);
});
