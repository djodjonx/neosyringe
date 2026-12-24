/**
 * A tsconfig project on disk (`module: nodenext`, `type: module`) for the imports that name no module: the tests of core, of
 * the CLI, of the plugin, of the editor and the e2e one write the same projects and expect the same messages.
 */
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

/** The text TypeScript gives for a relative import with no extension that finds a file once `.js` is added (TS2835). */
export const needsExtension = (specifier: string): string =>
  "Relative import paths need explicit file extensions in ECMAScript imports when '--moduleResolution' is 'node16' or 'nodenext'. "
  + `Did you mean '${specifier}.js'?`;

/** The text TypeScript gives for a specifier that finds nothing (TS2307). */
export const noSuchModule = (specifier: string): string => `Cannot find module '${specifier}' or its corresponding type declarations.`;

/** What an error says when the compiler has no diagnostic at the specifier. */
export const NO_DIAGNOSTIC = "The compiler finds no module for it: check 'module' and 'moduleResolution' in the tsconfig.";

/** A service the projects import without the extension `nodenext` asks for. */
export const LOGGER = 'export class Logger {}\n';

const scratch: string[] = [];

/** Removes every project this module wrote. */
export function removeProjects(): void {
  for (const directory of scratch.splice(0)) rmSync(directory, { recursive: true, force: true });
}

/** Writes `files` (their paths are relative to the root) beside a `tsconfig.json` and a stub of neosyringe. Returns the root, with `/`. */
export function writeProject(files: Readonly<Record<string, string>>): string {
  // `.native` expands the 8.3 short names of a Windows runner: the compiler names files by their long path.
  const root = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'neo-unresolved-'))).replace(/\\/g, '/');
  scratch.push(root);
  const all: Record<string, string> = {
    'package.json': JSON.stringify({ name: 'app', type: 'module' }),
    'tsconfig.json': JSON.stringify({
      compilerOptions: { target: 'ES2022', module: 'nodenext', moduleResolution: 'nodenext', strict: true, types: [], noEmit: true, skipLibCheck: true },
      include: ['src'],
    }),
    'node_modules/@djodjonx/neosyringe/package.json': JSON.stringify({ name: '@djodjonx/neosyringe', version: '1.0.0', type: 'module', types: 'index.d.ts' }),
    'node_modules/@djodjonx/neosyringe/index.d.ts': [
      'export declare function defineBuilderConfig<T>(config: T): T;',
      'export declare function definePartialConfig<T>(config: T): T;',
      'export declare function useInterface<T>(): { readonly __type?: T };',
      'export declare function useProperty<T>(owner: unknown, name: string): { readonly __type?: T };',
      '',
    ].join('\n'),
    ...files,
  };
  for (const [name, text] of Object.entries(all)) {
    mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    writeFileSync(path.join(root, name), text);
  }
  return root;
}

/** The import of `@djodjonx/neosyringe` every container file starts with. */
export const NEO = "import { defineBuilderConfig, definePartialConfig, useInterface } from '@djodjonx/neosyringe';\n";

/** A file of one container: its imports, then its registrations. */
export function containerFile(imports: readonly string[], registrations: readonly string[], name = 'App'): string {
  return [
    NEO.trimEnd(),
    ...imports,
    `export const ${name} = defineBuilderConfig({`,
    `  name: '${name}',`,
    '  injections: [',
    ...registrations.map((registration) => `    ${registration},`),
    '  ],',
    '});',
    '',
  ].join('\n');
}

/** The offset of a specifier (quotes included) in a source, and its length. */
export function specifierSpan(source: string, specifier: string): { start: number; length: number } {
  return { start: source.indexOf(`'${specifier}'`), length: specifier.length + 2 };
}

/** The whole message of the unresolved import of `specifier`, written in `source` at `file`. */
export function unresolvedAt(file: string, source: string, specifier: string, reason: string): string {
  const before = source.slice(0, specifierSpan(source, specifier).start).split('\n');
  return `NEO_TOKEN_UNSUPPORTED: unresolved-import "${specifier}" at ${file}:${before.length}:${before.at(-1)!.length + 1}. ${reason}`;
}
