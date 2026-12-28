import * as ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import init from '../src/index';
import {
  containerFile,
  didYouMean,
  LOGGER,
  needsExtension,
  removeProjects,
  specifierSpan,
  unresolvedAt,
  unresolvedNameAt,
  writeProject,
} from '../../core/tests/helpers/unresolvedProject';

// Acceptance line -> test: A9 same file, A10 other file, A1 bad resolve, A11 token only.

const services: ts.LanguageService[] = [];
afterEach(() => {
  for (const service of services.splice(0)) service.dispose();
  removeProjects();
});

/** The NeoSyringe diagnostics the editor shows on `file` of the project at `root`. */
function editorDiagnostics(root: string, file: string): ts.Diagnostic[] {
  const config = ts.getParsedCommandLineOfConfigFile(`${root}/tsconfig.json`, {}, {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
      throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'));
    },
  });
  if (config === undefined) throw new Error('the tsconfig did not parse');
  const service = ts.createLanguageService({
    getScriptFileNames: () => config.fileNames,
    getScriptVersion: () => '1',
    getScriptSnapshot: (name) => {
      const content = ts.sys.readFile(name);
      return content === undefined ? undefined : ts.ScriptSnapshot.fromString(content);
    },
    getCurrentDirectory: () => root,
    // Without it the compiler lowercases the paths, and a case-sensitive disk does not find the files.
    useCaseSensitiveFileNames: () => ts.sys.useCaseSensitiveFileNames,
    getCompilationSettings: () => config.options,
    getDefaultLibFileName: (options) => ts.getDefaultLibFilePath(options),
    fileExists: ts.sys.fileExists,
    readFile: ts.sys.readFile,
    readDirectory: ts.sys.readDirectory,
    directoryExists: ts.sys.directoryExists,
  });
  services.push(service);
  const proxy = init({ typescript: ts }).create({ languageService: service, project: { getCurrentDirectory: () => root } });
  return proxy.getSemanticDiagnostics(`${root}/${file}`).filter((diagnostic) => String(diagnostic.messageText).startsWith('[NeoSyringe]'));
}

/** Where a diagnostic, or a related information, is drawn. */
const placeOf = (item: ts.DiagnosticRelatedInformation): unknown[] => [item.file?.fileName, item.start, item.length];

describe('the editor shows an import that names no module', () => {
  it('same file', () => {
    const container = containerFile(["import { Logger } from './logger';"], ['{ token: Logger }']);
    const root = writeProject({ 'src/logger.ts': LOGGER, 'src/container.ts': container });

    const found = editorDiagnostics(root, 'src/container.ts');

    const { start, length } = specifierSpan(container, './logger');
    expect(found.map((diagnostic) => [...placeOf(diagnostic), diagnostic.messageText])).toEqual([
      [`${root}/src/container.ts`, start, length, `[NeoSyringe] ${unresolvedAt('src/container.ts', container, './logger', needsExtension('./logger'))}`],
    ]);
  }, 60_000);

  it('other file', () => {
    // The first registration that needs the import is the one the error is shown on.
    const container = containerFile(
      ["import { Service } from './service.js';", 'interface IService {}'],
      ['{ token: Service }', '{ token: useInterface<IService>(), provider: Service }'],
    );
    const service = "import { Logger } from './logger';\nexport class Service { constructor(public logger: Logger) {} }\n";
    const root = writeProject({ 'src/logger.ts': LOGGER, 'src/service.ts': service, 'src/container.ts': container });

    const found = editorDiagnostics(root, 'src/container.ts');

    const registration = '{ token: Service }';
    const needs = [`${root}/src/container.ts`, container.indexOf(registration), registration.length];
    const { start, length } = specifierSpan(service, './logger');
    expect(found.map((diagnostic) => [...placeOf(diagnostic), diagnostic.messageText])).toEqual([
      [...needs, `[NeoSyringe] ${unresolvedAt('src/service.ts', service, './logger', needsExtension('./logger'))}`],
    ]);
    const [specifier, ...others] = found[0]!.relatedInformation!;
    expect(placeOf(specifier!)).toEqual([`${root}/src/service.ts`, start, length]);
    // The fix line stays on the span of the error.
    expect(others.map(placeOf)).toEqual([needs]);
  }, 60_000);
});

const K = [
  "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
  'export interface ILog {}',
  "export const app = defineBuilderConfig({ name: 'K', injections: [] });",
  '',
].join('\n');

/** The one diagnostic on the name `ILogg` of the import of `text`, and its fix line. */
function expectAtTheName(root: string, text: string): void {
  const found = editorDiagnostics(root, 'src/app.ts');

  const start = text.indexOf('ILogg');
  const message = unresolvedNameAt('src/app.ts', text, 'ILogg', start, didYouMean('./k.js', 'ILogg', 'ILog'));
  expect(found.map((diagnostic) => [...placeOf(diagnostic), diagnostic.messageText])).toEqual([
    [`${root}/src/app.ts`, start, 'ILogg'.length, `[NeoSyringe] ${message}`],
  ]);
  expect(found[0]!.relatedInformation!.map((item) => String(item.messageText).startsWith('Fix: '))).toEqual([true]);
}

describe('the editor shows a token call over a broken import', () => {
  it('bad resolve', () => {
    const app = [
      "import { useInterface } from '@djodjonx/neosyringe';",
      "import type { ILogg } from './k.js';",
      "import { app } from './k.js';",
      'export const log = app.resolve(useInterface<ILogg>());',
      '',
    ].join('\n');

    expectAtTheName(writeProject({ 'src/k.ts': K, 'src/app.ts': app }), app);
  }, 60_000);

  it('token only', () => {
    const app = [
      "import { useInterface } from '@djodjonx/neosyringe';",
      "import type { ILogg } from './k.js';",
      'export const T = useInterface<ILogg>();',
      '',
    ].join('\n');

    expectAtTheName(writeProject({ 'src/k.ts': K, 'src/app.ts': app }), app);
  }, 60_000);
});
