import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

/**
 * The golden corpus: which cases it holds, where their sources are, and how a stored path is written.
 * Nothing here runs the tool. `golden-outputs.ts` does.
 */

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

/** `GOLDEN_ROOT` lets a test run on a copy of the corpus (the CI check of a missing file does). */
export const GOLDEN_ROOT = process.env.GOLDEN_ROOT
  ? path.resolve(process.env.GOLDEN_ROOT)
  : path.join(REPO_ROOT, 'tests/golden');

export const SOURCES_DIR = path.join(GOLDEN_ROOT, 'sources');
export const EXPECTED_DIR = path.join(GOLDEN_ROOT, 'expected');
export const TSCONFIG = path.join(GOLDEN_ROOT, 'tsconfig.json');

export const EMITTERS = ['reference', 'optimized'] as const;
export const DEBUGS = ['on', 'off'] as const;
export type Emitter = (typeof EMITTERS)[number];
export type Debug = (typeof DEBUGS)[number];

/** The two codes the generated container throws at run time. They never come out of the analyzer. */
export const RUNTIME_CODES = ['NEO_FACTORY_CONTEXT_EXPIRED', 'NEO_FACTORY_RETURNED_PROMISE'] as const;

/** Sources written for the corpus alone: each holds one literal of the config the examples do not all show. */
export const CONFIG_CASES = ['profile-full', 'profile-minimal', 'mode-open', 'mode-closed', 'edge-end-of-file'] as const;

/** Every `DiagnosticCode`, read from the type itself so a new code makes the corpus guard fail. */
export function diagnosticCodes(): string[] {
  const text = readFileSync(path.join(REPO_ROOT, 'packages/core/src/model/graph.ts'), 'utf8');
  const start = text.indexOf('export type DiagnosticCode =');
  const end = text.indexOf(';', start);
  return [...text.slice(start, end).matchAll(/'(NEO_[A-Z_]+)'/g)].map((match) => match[1]);
}

export interface GoldenCase {
  /** `examples/` path without extension, `/` as `-`; or `diag-<code>`; or one of CONFIG_CASES. */
  name: string;
  kind: 'example' | 'diagnostic' | 'config';
  /** The file the plugin and the transformer are given, relative to `sources/<name>/`. */
  entry: string;
  /** For an example: the file of `examples/` the case is a copy of, relative to the repository. */
  example?: string;
  /** For an example: every local file the entry reads, relative to the repository, entry first. */
  closure?: string[];
}

function posix(file: string): string {
  return file.split(path.sep).join('/');
}

/** Every `.ts` file under `examples/` that calls `defineBuilderConfig`, relative to the repository. */
export function exampleFiles(): string[] {
  const found: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')
        && readFileSync(full, 'utf8').includes('defineBuilderConfig')) found.push(posix(path.relative(REPO_ROOT, full)));
    }
  };
  walk(path.join(REPO_ROOT, 'examples'));
  return found.sort();
}

/** `examples/setup/vite/src/container.ts` -> `setup-vite-src-container`. */
export function caseNameOf(example: string): string {
  return example.replace(/^examples\//, '').replace(/\.ts$/, '').split('/').join('-');
}

function resolveLocal(from: string, specifier: string): string | undefined {
  const base = path.resolve(path.dirname(from), specifier);
  // A Deno source names the file with its extension, an ES module source the `.js` file its build writes.
  const own = base.endsWith('.ts') ? [base] : base.endsWith('.js') ? [base.replace(/\.js$/, '.ts')] : [];
  for (const candidate of [...own, `${base}.ts`, path.join(base, 'index.ts')]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return undefined;
}

/** The entry and every relative import it reaches, transitively. Third-party imports are not followed. */
export function localClosure(entry: string): string[] {
  const seen: string[] = [];
  const visit = (file: string): void => {
    if (seen.includes(file)) return;
    seen.push(file);
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, false);
    for (const statement of source.statements) {
      if ((ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement))
        && statement.moduleSpecifier && ts.isStringLiteral(statement.moduleSpecifier)
        && statement.moduleSpecifier.text.startsWith('.')) {
        const target = resolveLocal(file, statement.moduleSpecifier.text);
        if (target) visit(target);
      }
    }
  };
  visit(path.join(REPO_ROOT, entry));
  return seen.map((file) => posix(path.relative(REPO_ROOT, file)));
}

function commonDirectory(files: readonly string[]): string {
  const parts = files.map((file) => path.posix.dirname(file).split('/'));
  const shared: string[] = [];
  for (let index = 0; index < parts[0].length; index += 1) {
    if (parts.every((list) => list[index] === parts[0][index])) shared.push(parts[0][index]);
    else break;
  }
  return shared.join('/');
}

/** Where each file of a closure is stored: relative to `sources/<case>/`, same layout below their common directory. */
export function storedLayout(closure: readonly string[]): Map<string, string> {
  const base = commonDirectory(closure);
  return new Map(closure.map((file) => [file, path.posix.relative(base, file)]));
}

export function goldenCases(): GoldenCase[] {
  const cases: GoldenCase[] = [];
  for (const example of exampleFiles()) {
    const closure = localClosure(example);
    cases.push({
      name: caseNameOf(example),
      kind: 'example',
      entry: storedLayout(closure).get(example) ?? path.posix.basename(example),
      example,
      closure,
    });
  }
  for (const code of diagnosticCodes()) cases.push({ name: `diag-${code}`, kind: 'diagnostic', entry: 'container.ts' });
  for (const name of CONFIG_CASES) cases.push({ name, kind: 'config', entry: 'container.ts' });
  return cases;
}

export function sourceDirOf(golden: GoldenCase): string {
  return path.join(SOURCES_DIR, golden.name);
}

export function entryOf(golden: GoldenCase): string {
  return path.join(sourceDirOf(golden), golden.entry);
}

/** The `.ts` files of a case that are the case's own, not a package of its `node_modules`. */
export function sourceFilesOf(golden: GoldenCase): string[] {
  const dir = sourceDirOf(golden);
  const found: string[] = [];
  const walk = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules') walk(full);
      } else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')) found.push(full);
    }
  };
  if (existsSync(dir)) walk(dir);
  return found.sort();
}

/** Spellings of the corpus root a message may carry: the path as given, and the path the file system resolves it to. */
function rootSpellings(): string[] {
  const spellings = new Set<string>();
  for (const root of [GOLDEN_ROOT, existsSync(GOLDEN_ROOT) ? realpathSync(GOLDEN_ROOT) : GOLDEN_ROOT]) {
    spellings.add(root);
    spellings.add(root.split(path.sep).join('/'));
  }
  return [...spellings].sort((a, b) => b.length - a.length);
}

/** A path of the corpus, relative to the corpus root, with `/` separators. */
export function storedPath(file: string): string {
  const slashed = file.split(path.sep).join('/').replace(/\\/g, '/');
  for (const root of rootSpellings()) {
    const prefix = `${root.split(path.sep).join('/')}/`;
    if (slashed.startsWith(prefix)) return slashed.slice(prefix.length);
  }
  return slashed;
}

/** The corpus root as a message may spell it: relative to the working directory, with `/` or with the native separator. */
function relativeSpellings(): string[] {
  const relative = path.relative(process.cwd(), GOLDEN_ROOT);
  if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) return [];
  return [...new Set([`${relative.split(path.sep).join('/')}/`, `${relative}${path.sep}`])];
}

/** Text with every spelling of the corpus root removed, so a stored message holds paths of the corpus only. */
export function portable(text: string): string {
  let result = text;
  for (const root of rootSpellings()) {
    const slashed = root.split(path.sep).join('/');
    result = result.split(`${slashed}/`).join('').split(slashed).join('.');
  }
  for (const prefix of relativeSpellings()) result = result.split(prefix).join('');
  return result;
}

/** Compiler options of the corpus project, read from its tsconfig. */
export function corpusOptions(): ts.CompilerOptions {
  const read = ts.readConfigFile(TSCONFIG.replace(/\\/g, '/'), ts.sys.readFile);
  if (read.error) throw new Error(`cannot read ${storedPath(TSCONFIG)}`);
  return ts.parseJsonConfigFileContent(read.config, ts.sys, GOLDEN_ROOT).options;
}
