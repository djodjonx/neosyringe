import * as ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import { NEO, removeProjects, writeProject } from '../../core/tests/helpers/unresolvedProject';
import init from '../src/index';

// #629, #628, A11: what the editor shows in the file of nested partials and in the file of their container.

afterEach(removeProjects);

const file = (...written: string[]): string => `${NEO}${written.join('\n')}\n`;

function serviceOf(root: string): ts.LanguageService {
  const files = [`${root}/src/partials.ts`, `${root}/src/container.ts`];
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

/** Each NeoSyringe diagnostic of the two files: its message, the text it covers, and where its related lines point in the other. */
function shown(partials: string, container: string): { partials: unknown[]; container: unknown[] } {
  const root = writeProject({ 'src/partials.ts': partials, 'src/container.ts': container });
  const service = init({ typescript: ts }).create({ languageService: serviceOf(root), project: { getCurrentDirectory: () => root } });
  const of = (name: string): unknown[] => service.getSemanticDiagnostics(`${root}/src/${name}`)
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
  return { partials: of('partials.ts'), container: of('container.ts') };
}

const container = (injections: string, ...more: string[]): string => file(
  "import { p, A } from './partials.js';",
  `export const c = defineBuilderConfig({ name: 'C', extends: [p], injections: [${injections}] });`,
  ...more,
);

describe('nested partials in the editor', () => {
  it('valid', () => {
    const partials = file(
      'export class A {}',
      'const p0 = definePartialConfig({ injections: [{ token: A }] });',
      'export const p = definePartialConfig({ extends: [p0], injections: [] });',
    );
    const source = container('{ token: S }', 'class S { constructor(readonly a: A) {} }', 'c.resolve(A);');

    expect(shown(partials, source)).toEqual({ partials: [], container: [] });
  }, 60_000);

  it('cycle', () => {
    const partials = file(
      'export class A { a = 1; constructor(b: B) {} }',
      'export class B { b = 1; constructor(a: A) {} }',
      'const p1 = definePartialConfig({ expects: [B], injections: [{ token: A }] });',
      'const p2 = definePartialConfig({ expects: [A], injections: [{ token: B }] });',
      'export const p = definePartialConfig({ extends: [p1, p2], injections: [] });',
    );
    const message = '[NeoSyringe] NEO_CYCLE: Circular dependency detected: A -> B -> A';

    expect(shown(partials, container(''))).toEqual({
      partials: [{ message, text: '{ token: B }', line: 5, related: [] }],
      container: [{
        message,
        text: 'p',
        line: 3,
        related: [{ file: 'partials.ts', text: '{ token: B }', line: 5, message: 'The cycle closes here.' }],
      }],
    });
  }, 60_000);

  it('expects', () => {
    const partials = file(
      'export class A {}',
      'const p0 = definePartialConfig({ expects: [A], injections: [] });',
      'export const p = definePartialConfig({ extends: [p0], injections: [] });',
    );
    const message = "[NeoSyringe] NEO_MISSING_PROVIDER: Missing token: 'A' is declared in 'p0.expects' but is not provided by this builder or its parent container.";

    expect(shown(partials, container(''))).toEqual({
      partials: [],
      container: [{ message, text: "defineBuilderConfig({ name: 'C', extends: [p], injections: [] })", line: 3, related: [] }],
    });
  }, 60_000);
});
