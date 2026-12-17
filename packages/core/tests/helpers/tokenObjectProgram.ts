import path from 'node:path';
import * as ts from 'typescript';
import { hasText, textAt, tsPath, virtualResolved } from './tsPath';

/** The real marker types: `useInterface<T>()` is an `InterfaceToken<T>`, so an unfollowed read has a type to refuse. */
const NEO_SOURCE = path.resolve(__dirname, '../../../neosyringe/src/index.ts');

const OPTIONS: ts.CompilerOptions = {
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  strict: true,
  skipLibCheck: true,
  noEmit: true,
  baseUrl: '/',
  paths: { '@djodjonx/neosyringe': [NEO_SOURCE] },
};

const ROOT = path.resolve(__dirname, '../..');

/**
 * The files that are not fixtures (the TypeScript lib, the marker types) are parsed once for the whole test file: a
 * program per shape would parse them again each time, and the shape tables below build dozens of programs.
 */
const parsed = new Map<string, ts.SourceFile>();

/** The files of a fixture, by name (`main.ts`, `tokens.ts`). They all sit next to each other under the package root. */
export type Files = Readonly<Record<string, string>>;

/** The types every fixture shares. A file imports them, so no fixture depends on another one's declarations. */
export const SHARED_TYPES = `
export interface ILogger { log(): void }
export interface IRepo { find(): void }
export interface IMail { send(): void }
export class ConsoleLogger implements ILogger { log() {} }
export class SqlRepo implements IRepo { find() {} }
export class SmtpMail implements IMail { send() {} }
export class Db { query() {} }
`;

/** An in-memory program. `main.ts` is the entry point. A relative import reads another file of `files`. */
export function tokenObjectProgram(files: Files): ts.Program {
  const texts = new Map<string, string>(
    Object.entries({ 'shared.ts': SHARED_TYPES, ...files }).map(([name, text]) => [path.join(ROOT, 'tests/.token-object', name), text]),
  );
  const host = ts.createCompilerHost(OPTIONS);
  const readSource = host.getSourceFile.bind(host);
  const readFile = host.readFile.bind(host);
  const fileExists = host.fileExists.bind(host);
  host.fileExists = (fileName) => hasText(texts, fileName) || fileExists(fileName);
  host.readFile = (fileName) => textAt(texts, fileName) ?? readFile(fileName);
  host.getSourceFile = (fileName, languageVersion, onError, shouldCreateNewSourceFile) => {
    const text = textAt(texts, fileName);
    if (text !== undefined) return ts.createSourceFile(fileName, text, languageVersion, true);
    const key = `${languageVersion}:${fileName}`;
    const cached = parsed.get(key);
    if (cached) return cached;
    const source = readSource(fileName, languageVersion, onError, shouldCreateNewSourceFile);
    if (source) parsed.set(key, source);
    return source;
  };
  const resolve = (moduleName: string, containingFile: string): ts.ResolvedModuleFull | undefined => {
    const candidate = virtualResolved(texts, containingFile, moduleName);
    if (candidate !== undefined) return { resolvedFileName: candidate, extension: ts.Extension.Ts, isExternalLibraryImport: false };
    return ts.resolveModuleName(moduleName, containingFile, OPTIONS, host).resolvedModule;
  };
  host.resolveModuleNames = (names, containingFile) => names.map((name) => resolve(name, containingFile));
  host.resolveModuleNameLiterals = (literals, containingFile) => literals.map((literal) => ({
    resolvedModule: resolve(literal.text, containingFile),
  }));
  const entries = [...texts.keys()].filter((name) => !name.endsWith('shared.ts'));
  return ts.createProgram(entries, OPTIONS, host);
}

/** The path of a fixture file, as the program names it: TypeScript names every file with forward slashes, also on Windows. */
export function fixturePath(name: string): string {
  return tsPath(path.join(ROOT, 'tests/.token-object', name));
}

/**
 * Marks a token expression in a template: `‹TOKENS.Logger›`. The marks leave the text, and the range they wrapped is
 * where a diagnostic must sit.
 */
export function marked(template: string): { text: string; start: number; end: number } {
  const open = template.indexOf('‹');
  const close = template.indexOf('›');
  if (open < 0 || close < open) throw new Error('fixture: one ‹expression› mark is required');
  const text = template.replace('‹', '').replace('›', '');
  return { text, start: open, end: close - 1 };
}
