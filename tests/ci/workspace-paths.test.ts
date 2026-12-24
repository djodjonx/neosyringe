import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { isRecord, recordOf, stringField } from './helpers/json';

// #489: the root `pnpm typecheck` reads sources, so it passes after the install alone, with no build folder.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

interface WorkspacePackage {
  name: string;
  folder: string;
  private: boolean;
  exports?: Record<string, unknown>;
}

type Paths = Readonly<Record<string, readonly string[]>>;

/** `file` from the root of the repository, written with `/`. */
function fromRoot(file: string): string {
  return path.relative(root, file).split(path.sep).join('/');
}

/** True for a path that is, or is below, the build folder of a package, behind a workspace link too. */
function isBuilt(file: string): boolean {
  const real = ts.sys.realpath?.(file) ?? file;
  return /^packages\/[^/]+\/dist(\/|$)/.test(fromRoot(real));
}

function rootConfig(): ts.ParsedCommandLine {
  const read = ts.readConfigFile(path.join(root, 'tsconfig.json'), ts.sys.readFile);
  if (read.error) throw new Error(ts.flattenDiagnosticMessageText(read.error.messageText, '\n'));
  return ts.parseJsonConfigFileContent(read.config, ts.sys, root);
}

/** A compiler host that sees the repository as a fresh clone: no `packages/<folder>/dist`. */
function freshHost(options: ts.CompilerOptions): ts.CompilerHost {
  const host = ts.createCompilerHost(options);
  const fileExists = host.fileExists.bind(host);
  const readFile = host.readFile.bind(host);
  const directoryExists = host.directoryExists?.bind(host) ?? ts.sys.directoryExists;
  host.fileExists = (file) => !isBuilt(file) && fileExists(file);
  host.readFile = (file) => (isBuilt(file) ? undefined : readFile(file));
  host.directoryExists = (directory) => !isBuilt(directory) && directoryExists(directory);
  return host;
}

function workspacePackages(): WorkspacePackage[] {
  const folders = readdirSync(path.join(root, 'packages'), { withFileTypes: true }).filter((entry) => entry.isDirectory());
  return folders.map(({ name: folder }) => {
    const manifest = recordOf(readFileSync(path.join(root, 'packages', folder, 'package.json'), 'utf8'), `${folder}/package.json`);
    const exported = manifest['exports'];
    return { name: stringField(manifest, 'name'), folder, private: manifest['private'] === true, exports: isRecord(exported) ? exported : undefined };
  });
}

/** Each published entry with no mapping, or with a target that is missing or not below the `src` of its own package. */
function unmappedEntries(packages: readonly WorkspacePackage[], paths: Paths, exists: (file: string) => boolean): string[] {
  return packages
    .filter((pkg) => !pkg.private)
    .flatMap((pkg) => {
      const sources = `packages/${pkg.folder}/src`;
      const isSource = (target: string): boolean => {
        const file = path.posix.normalize(target);
        return (file === sources || file.startsWith(`${sources}/`)) && exists(file);
      };
      return Object.keys(pkg.exports ?? {})
        .map((subpath) => `${pkg.name}${subpath.slice(1)}`)
        .filter((entry) => {
          const targets = paths[entry] ?? [];
          return targets.length === 0 || !targets.every(isSource);
        });
    });
}

describe('root typecheck reads the sources', () => {
  // The whole repository is typechecked once: about 11 s here, more on a busy runner.
  it('the root program typechecks with no build folder', { timeout: 120_000 }, () => {
    const config = rootConfig();
    const options = { ...config.options, noEmit: true };
    const program = ts.createProgram(config.fileNames, options, freshHost(options));
    const diagnostics = ts.getPreEmitDiagnostics(program).map((diagnostic) => {
      const file = diagnostic.file ? fromRoot(diagnostic.file.fileName) : 'tsconfig.json';
      return `${file} TS${String(diagnostic.code)}: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')}`;
    });

    expect(diagnostics).toEqual([]);
    // A filter that stops matching would leave the test green on a built worktree.
    expect(program.getSourceFiles().map((file) => file.fileName).filter(isBuilt)).toEqual([]);
  });

  it('every published workspace entry is mapped to its sources', () => {
    const paths: Paths = rootConfig().options.paths ?? {};
    expect(unmappedEntries(workspacePackages(), paths, (file) => existsSync(path.join(root, file)))).toEqual([]);

    const files = new Set(['packages/one/src', 'packages/one/src/index.ts', 'packages/one/dist/index.d.ts', 'packages/two/src/index.ts']);
    const namedFor = (exported: Record<string, unknown> | undefined, mapping: Paths, isPrivate = false): string[] =>
      unmappedEntries([{ name: '@w/pkg', folder: 'one', private: isPrivate, exports: exported }], mapping, (file) => files.has(file));
    const main = { '.': {} };

    expect(namedFor(main, {})).toEqual(['@w/pkg']);
    expect(namedFor({ '.': {}, './x': {} }, {})).toEqual(['@w/pkg', '@w/pkg/x']);
    expect(namedFor({ './x': {} }, { '@w/pkg/x': ['./packages/one/dist/index.d.ts'] })).toEqual(['@w/pkg/x']);
    expect(namedFor(main, { '@w/pkg': ['./packages/one/src/missing.ts'] })).toEqual(['@w/pkg']);
    expect(namedFor(main, { '@w/pkg': ['./packages/two/src/index.ts'] })).toEqual(['@w/pkg']);
    expect(namedFor(undefined, {})).toEqual([]);
    expect(namedFor(main, {}, true)).toEqual([]);
    expect(namedFor(main, { '@w/pkg': ['./packages/one/src'] })).toEqual([]);
  });
});
