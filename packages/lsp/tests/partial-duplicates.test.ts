import * as ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import { NEO, removeProjects, writeProject } from '../../core/tests/helpers/unresolvedProject';
import init from '../src/index';

// #578, A10: what the editor shows in the file of the partials and in the file of the containers.

afterEach(removeProjects);

const PARTIALS = `${NEO}export class A {}
export const p1 = definePartialConfig({ injections: [{ token: A }] });
export const p2 = definePartialConfig({ injections: [{ token: A }] });
`;

const CONTAINERS = `${NEO}import { p1, p2 } from './partials.js';
export const one = defineBuilderConfig({ name: 'One', extends: [p1, p2], injections: [] });
export const two = defineBuilderConfig({ name: 'Two', extends: [p1, p2], injections: [] });
`;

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

const MESSAGE = "[NeoSyringe] NEO_DUPLICATE_PROVIDER: Duplicate registration: 'A' is already registered in partial 'p1'.";

describe('duplicates between partials in the editor', () => {
  it('per file', () => {
    const root = writeProject({ 'src/partials.ts': PARTIALS, 'src/container.ts': CONTAINERS });
    const plugin = init({ typescript: ts });
    const service = plugin.create({ languageService: serviceOf(root), project: { getCurrentDirectory: () => root } });

    expect({ partials: shown(service, `${root}/src/partials.ts`), container: shown(service, `${root}/src/container.ts`) }).toEqual({
      partials: [{ message: MESSAGE, text: 'token: A', line: 4, related: [] }],
      container: [{
        message: MESSAGE,
        text: 'p2',
        line: 3,
        related: [{ file: 'partials.ts', text: 'token: A', line: 4, message: 'The duplicate registration is here.' }],
      }],
    });
  }, 60_000);
});
