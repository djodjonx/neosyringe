import * as ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import init from '../src/index';
import {
  aliasTarget,
  duplicateContainer,
  factoryEntry,
  otherInstantiation,
  sameNameOtherFile,
  undeclared,
  unexportedName,
  type Mistake,
} from '../../core/tests/helpers/commonMistakes';
import { removeProjects, writeProject } from '../../core/tests/helpers/unresolvedProject';

// Acceptance lines of #588 through the language service plugin.

const services: ts.LanguageService[] = [];
afterEach(() => {
  for (const service of services.splice(0)) service.dispose();
  removeProjects();
});

/** The editor of the project at `root`. */
function editor(root: string): ts.LanguageService {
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
  return init({ typescript: ts }).create({ languageService: service, project: { getCurrentDirectory: () => root } });
}

/** Compares what the editor draws on the files of the errors: each start, message and fix. */
function expectEditor({ files, errors }: Mistake): void {
  const root = writeProject(files);
  const proxy = editor(root);
  const found = [...new Set(errors.map((error) => error.file))].flatMap((file) =>
    proxy.getSemanticDiagnostics(`${root}/${file}`)
      .filter((diagnostic) => String(diagnostic.messageText).startsWith('[NeoSyringe]'))
      .sort((left, right) => left.start! - right.start!));

  // The editor writes the code before a message that does not say it.
  const shown = (message: ts.Diagnostic['messageText'], expected: string): string => {
    const text = String(message).replace('[NeoSyringe] ', '');
    return expected.startsWith('NEO_') ? text : text.replace(/^NEO_[A-Z_]+: /, '');
  };
  expect(found.map((diagnostic, index) => [diagnostic.file?.fileName, diagnostic.start, shown(diagnostic.messageText, errors[index]?.message ?? '')])).toEqual(
    errors.map((error) => [`${root}/${error.file}`, error.start, error.message]),
  );
  errors.forEach((error, index) => {
    const related = found[index]!.relatedInformation ?? [];
    expect(related.map((item) => ts.flattenDiagnosticMessageText(item.messageText, '\n')).join('\n')).toContain(error.fix);
  });
}

describe('the common mistakes in the editor', () => {
  it('A1 editor', () => {
    expectEditor(undeclared());
  }, 60_000);

  it('A2 editor', () => {
    expectEditor(unexportedName());
  }, 60_000);

  it('A3 editor', () => {
    expectEditor(otherInstantiation());
  }, 60_000);

  it('A4 editor', () => {
    expectEditor(sameNameOtherFile());
  }, 60_000);

  it('A5 editor', () => {
    expectEditor(duplicateContainer());
  }, 60_000);

  it('factory label editor', () => {
    expectEditor(factoryEntry());
  }, 60_000);

  it('alias label editor', () => {
    expectEditor(aliasTarget());
  }, 60_000);
});
