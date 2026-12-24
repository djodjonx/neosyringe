import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { extractTarball } from '../../scripts/ci/lib/tarball-proof.mjs';
import { placeArchives } from './helpers/archives';
import { publishedPackages } from './helpers/docs-package-files';

// #474: what a first user meets. The imports the plugin comments write and the npm keywords are read from the packed
// packages (`pnpm build` first), and no debug leftover stays in the repository.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PLUGIN_SOURCES = 'packages/unplugin/src';
const KEYWORDS = ['typescript', 'dependency-injection', 'di', 'ioc', 'inversion-of-control', 'container', 'compile-time'];
const LEFTOVERS = ['test-topo.mjs', 'packages/core/test-topo.mjs', 'packages/lsp/INTELLIJ-DEBUG-REPORT.md'];
// Packing six packages runs `pnpm pack` six times: slower than the default 5 s.
const PACK_TIMEOUT = 180_000;

/** A project whose `node_modules` holds the packed packages, and their manifests by name. */
let project = '';
const manifests = new Map<string, { keywords?: string[] }>();

beforeAll(() => {
  project = realpathSync(mkdtempSync(path.join(tmpdir(), 'first-use-gaps-')));
  const archives = path.join(project, 'archives');
  mkdirSync(archives);
  placeArchives(archives, process.env.NEOSYRINGE_CANDIDATE, root, publishedPackages(root).map((entry) => entry.dir));
  for (const [index, file] of readdirSync(archives).filter((entry) => entry.endsWith('.tgz')).sort().entries()) {
    const unpacked = extractTarball(path.join(archives, file), path.join(project, 'unpacked', String(index)));
    const manifest = JSON.parse(readFileSync(path.join(unpacked, 'package.json'), 'utf8')) as { name: string; keywords?: string[] };
    manifests.set(manifest.name, manifest);
    const installed = path.join(project, 'node_modules', manifest.name);
    mkdirSync(path.dirname(installed), { recursive: true });
    renameSync(unpacked, installed);
  }
}, PACK_TIMEOUT);

afterAll(() => {
  if (project !== '') rmSync(project, { recursive: true, force: true });
});

/** The `import` statements of `@djodjonx/` packages that the comments of the `.ts` files under `dir` write. */
function commentImports(dir: string): { file: string; statement: string }[] {
  const found: { file: string; statement: string }[] = [];
  for (const entry of readdirSync(path.join(root, dir), { recursive: true, encoding: 'utf8' }).sort()) {
    if (!entry.endsWith('.ts')) continue;
    // The text of the comment lines, without their markers.
    const comments = readFileSync(path.join(root, dir, entry), 'utf8')
      .split('\n')
      .flatMap((line) => {
        const comment = /^\s*(?:\/\/|\/\*+|\*)\s?(.*)$/.exec(line);
        return comment ? [comment[1] ?? ''] : [];
      })
      .join('\n');
    for (const match of comments.matchAll(/\bimport\s+(?:[^'";]*?\bfrom\s+)?['"]@djodjonx\/[^'"]+['"]/g)) {
      found.push({ file: `${dir}/${entry}`, statement: `${match[0]};` });
    }
  }
  return found;
}

/** What TypeScript says of each statement, written alone in a module of the project: an unknown module or name is a problem. */
function importProblems(imports: readonly { file: string; statement: string }[]): string[] {
  const probes = imports.map((entry, index) => {
    const probe = path.join(project, `probe-${index}.mts`);
    writeFileSync(probe, `${entry.statement}\n`);
    return probe;
  });
  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    skipLibCheck: true,
    noEmit: true,
    types: [],
  };
  const program = ts.createProgram(probes, options);
  return imports.flatMap((entry, index) => {
    const source = program.getSourceFile(probes[index] ?? '');
    expect(source, `${entry.statement} is compiled`).toBeDefined();
    return program.getSemanticDiagnostics(source).map((diagnostic) => `${entry.file}: ${entry.statement} ${ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ')}`);
  });
}

describe('first-use gaps (#474)', () => {
  it('each import of the plugin comments resolves on the packed packages', () => {
    const imports = commentImports(PLUGIN_SOURCES);
    expect(imports.length, 'imports read from the comments').toBeGreaterThan(0);
    expect(importProblems(imports)).toEqual([]);
  });

  it('the six packed manifests share one list of keywords', () => {
    expect(manifests.size, 'packed manifests read').toBe(6);
    const listed = Object.fromEntries([...manifests].map(([name, manifest]) => [name, manifest.keywords]));
    expect(listed).toEqual(Object.fromEntries([...manifests.keys()].map((name) => [name, KEYWORDS])));
  });

  it('the debug leftovers are gone and nothing names them', () => {
    expect(LEFTOVERS.filter((file) => existsSync(path.join(root, file)))).toEqual([]);
    const self = path.relative(root, fileURLToPath(import.meta.url)).split(path.sep).join('/');
    const names = [...new Set(LEFTOVERS.map((file) => path.parse(file).name))];
    const searched = spawnSync('git', ['grep', '-n', '-I', '-F', ...names.flatMap((name) => ['-e', name]), '--', '.', `:(exclude)${self}`], { cwd: root, encoding: 'utf8' });
    // `git grep` exits 1 when no tracked file holds a name.
    expect({ status: searched.status, found: searched.stdout }).toEqual({ status: 1, found: '' });
  });
});
