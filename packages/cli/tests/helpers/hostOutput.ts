import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { run } from '../../src/index';

/**
 * What the CLI prints, for the host-output test: the in-process `run` of the source, with `console.log` and
 * `console.error` collected, started in a fixed project directory.
 *
 * Normalization, the same for the stored files and for the test:
 * - the absolute path of the repository (its real path too, `\` read as `/`) is `<repo>`, and the temporary directory
 *   of a `doctor` environment is `<tmp>`;
 * - a path below `<repo>` or `<tmp>` is written with `/` (a Windows path has `\`);
 * - every `major.minor.patch` version (TypeScript, packages, supported ranges) is `<semver>`, with a pre-release tail;
 * Each output file a command writes inside the project directory is removed once the command has ended.
 *
 * `doctor` reads the environment and never the application, and it reads the installed packages: in the repository their
 * export targets exist only after a build. It therefore runs in a temporary directory that holds its own `node_modules`
 * (a TypeScript and two NeoSyringe packages whose export targets exist), `ok`, or holds no tsconfig, `broken`.
 */

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const HOST_OUTPUT = path.join(REPO, 'packages/cli/tests/fixtures/host-output');

export const PROJECTS = {
  corpus: path.join(REPO, 'tests/golden'),
  error: path.join(HOST_OUTPUT, 'error-project'),
  clean: path.join(HOST_OUTPUT, 'clean-project'),
} as const;

export type ProjectName = keyof typeof PROJECTS;

export interface Captured {
  stdout: string;
  stderr: string;
  exitCode: number;
}

function replaceRoot(text: string, root: string, label: string): string {
  let result = text;
  for (const spelling of new Set([root, realpathSync(root)])) {
    result = result.split(spelling.split(path.sep).join('/')).join(label).split(spelling).join(label);
  }
  return result;
}

export function normalize(text: string, temporary?: string): string {
  let result = replaceRoot(text, REPO, '<repo>');
  if (temporary !== undefined) result = replaceRoot(result, temporary, '<tmp>');
  // A path below a root is written with `/`: on Windows the rest of the path has `\`, or `\\` in a JSON string.
  result = result.replace(/(<repo>|<tmp>)[^\s"]*/g, (tail) => tail.replace(/\\{1,2}/g, '/'));
  return result.replace(/\b\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?\b/g, '<semver>');
}

export function treeOf(directory: string): Set<string> {
  const found = new Set<string>();
  const walk = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      if (entry.name === 'node_modules') continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else found.add(full);
    }
  };
  walk(directory);
  return found;
}

function write(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

/** A temporary directory for `doctor`: `ok` holds a tsconfig and installed packages, `broken` holds nothing. The caller removes it. */
export function doctorEnvironment(kind: 'ok' | 'broken'): string {
  const directory = mkdtempSync(path.join(tmpdir(), `host-output-doctor-${kind}-`));
  if (kind === 'broken') return directory;
  write(path.join(directory, 'tsconfig.json'), JSON.stringify({ compilerOptions: { strict: true }, include: ['src'] }));
  write(path.join(directory, 'src/app.ts'), 'export const value = 1;\n');
  const modules = path.join(directory, 'node_modules');
  write(path.join(modules, 'typescript/package.json'), JSON.stringify({ name: 'typescript', version: '5.9.3' }));
  for (const name of ['neosyringe-core', 'neosyringe-ui']) {
    const folder = path.join(modules, '@djodjonx', name);
    write(path.join(folder, 'package.json'), JSON.stringify({
      name: `@djodjonx/${name}`,
      version: '0.5.0',
      exports: { '.': './dist/index.mjs' },
    }));
    write(path.join(folder, 'dist/index.mjs'), 'export {};\n');
  }
  return directory;
}

/** Runs `neosyringe-check <argv>` in `directory`; stdout and stderr are what the command printed through `console`. */
export async function capture(directory: string, argv: string[]): Promise<Captured> {
  const before = treeOf(directory);
  const cwd = process.cwd();
  const log = console.log;
  const error = console.error;
  const out: string[] = [];
  const err: string[] = [];
  console.log = (...args: unknown[]): void => {
    out.push(args.map(String).join(' '));
  };
  console.error = (...args: unknown[]): void => {
    err.push(args.map(String).join(' '));
  };
  process.chdir(directory);
  try {
    const exitCode = await run(argv);
    return {
      stdout: normalize(out.map((line) => `${line}\n`).join(''), directory),
      stderr: normalize(err.map((line) => `${line}\n`).join(''), directory),
      exitCode,
    };
  } finally {
    console.log = log;
    console.error = error;
    process.chdir(cwd);
    for (const file of treeOf(directory)) {
      if (!before.has(file) && existsSync(file)) rmSync(file, { force: true });
    }
  }
}

/** The stored text of a file, or a marker that no actual output equals when the file does not exist. */
export function stored(file: string): string {
  return existsSync(file) ? readFileSync(file, 'utf8') : '<no stored file>';
}
