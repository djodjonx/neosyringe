import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { assertPackedClean, AUDIT_EXCEPTIONS, auditPackage, TOOLING } from '../../scripts/ci/lib/archive-audit.mjs';
import { QualificationRefused } from '../../scripts/ci/lib/candidate.mjs';
import { extractTarball } from '../../scripts/ci/lib/tarball-proof.mjs';

// B2 (topic 08): what a packed package may carry. Every runtime import of its JavaScript is a declared dependency or
// peer, no file names a path of the build machine, no runtime import reaches the tooling of the repository.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const scratch: string[] = [];
const run = promisify(execFile);

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

// Read at collection: each real package has its own tests, so no test audits them all.
const REAL_PACKAGES = readdirSync(path.join(root, 'packages')).filter((name) => name !== 'vscode-extension');

interface RealArchive {
  readonly name: string;
  readonly folder: string;
}

let archives: Promise<RealArchive[]> | undefined;
let archivesDir = '';

afterAll(() => {
  if (archivesDir !== '') rmSync(archivesDir, { recursive: true, force: true });
});

/** The extracted archive of one package of `packages/*`, made by the real `pnpm pack`. */
async function packOne(name: string, into: string): Promise<RealArchive> {
  const dest = path.join(into, name);
  mkdirSync(dest);
  try {
    await run('pnpm', ['pack', '--pack-destination', dest], { cwd: path.join(root, 'packages', name), maxBuffer: 32 * 1024 * 1024 });
  } catch (error) {
    throw new Error(`pnpm pack failed for ${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
  const [tarball] = readdirSync(dest).filter((file) => file.endsWith('.tgz'));
  if (tarball === undefined) throw new Error(`pnpm pack made no tarball for ${name}`);
  return { name, folder: extractTarball(path.join(dest, tarball), path.join(dest, 'extracted')) };
}

/** The six packages packed together, once for the whole file: the packs run side by side, the tests that need them share the result. */
function realArchives(): Promise<RealArchive[]> {
  archives ??= (() => {
    archivesDir = mkdtempSync(path.join(tmpdir(), 'neosyringe-audit-real-'));
    return Promise.all(REAL_PACKAGES.map((name) => packOne(name, archivesDir)));
  })();
  return archives;
}

async function realArchive(name: string): Promise<RealArchive> {
  const archive = (await realArchives()).find((item) => item.name === name);
  if (archive === undefined) throw new Error(`no archive for packages/${name}`);
  return archive;
}

const audits = new Map<string, ReturnType<typeof auditPackage>>();

/** The audit of one real archive, made by the first test that reads it, so a test run alone still has it. */
async function realAudit(name: string): Promise<ReturnType<typeof auditPackage>> {
  const { folder } = await realArchive(name);
  const audit = audits.get(name) ?? auditPackage(folder);
  audits.set(name, audit);
  return audit;
}

const DOCTOR_REASON = 'doctor --probe-build resolves the plugin and one bundler from the project it checks, never from the CLI';

type Files = Record<string, string>;

/** An extracted package folder: `package.json` made from `manifest`, then `files`. */
function packageFolder(manifest: Record<string, unknown>, files: Files): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'neosyringe-audit-'));
  scratch.push(dir);
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: '@acme/pkg', version: '1.0.0', ...manifest }));
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), text);
  }
  return dir;
}

function refusalOf(call: () => unknown): { code: string; message: string } {
  try {
    call();
  } catch (error) {
    if (error instanceof QualificationRefused) return { code: error.code, message: error.message };
    throw error;
  }
  return expect.unreachable('the call did not throw');
}

describe('B2 archive audit', () => {
  it('B2 an undeclared runtime import is refused', () => {
    const dir = packageFolder({ dependencies: { declared: '1.0.0' } }, {
      'dist/index.mjs': "import { a } from 'declared/sub/path';\nimport { b } from 'ghost';\nexport { a, b };\n",
    });
    expect(auditPackage(dir).undeclared).toEqual([{ file: 'dist/index.mjs', specifier: 'ghost' }]);
    expect(refusalOf(() => assertPackedClean(dir))).toEqual({
      code: 'UNDECLARED_IMPORT',
      message: 'undeclared import: ghost in dist/index.mjs',
    });
  });

  it('B2 require, dynamic import and export-from are runtime imports, a scoped subpath names its package', () => {
    const dir = packageFolder({}, {
      'dist/a.cjs': "const x = require('ghost-require');\nmodule.exports = x;\n",
      'dist/b.mjs': "export const load = () => import('ghost-dynamic');\n",
      'dist/c.mjs': "export * from '@scope/ghost-star/deep/entry';\n",
      'dist/d.mjs': "export { y } from 'ghost-named';\n",
    });
    expect(auditPackage(dir).undeclared).toEqual([
      { file: 'dist/a.cjs', specifier: 'ghost-require' },
      { file: 'dist/b.mjs', specifier: 'ghost-dynamic' },
      { file: 'dist/c.mjs', specifier: '@scope/ghost-star/deep/entry' },
      { file: 'dist/d.mjs', specifier: 'ghost-named' },
    ]);
  });

  it('B2 a builtin, a relative path, the package itself, a dependency, a peer and an optional dependency pass', () => {
    const dir = packageFolder(
      {
        dependencies: { dep: '1.0.0' },
        peerDependencies: { peer: '>=1' },
        optionalDependencies: { optional: '1.0.0' },
      },
      {
        'dist/index.mjs': [
          "import fs from 'node:fs';",
          "import path from 'path';",
          "import { x } from './local.mjs';",
          "import { self } from '@acme/pkg/other';",
          "import dep from 'dep';",
          "import peer from 'peer/sub';",
          "import optional from 'optional';",
          'export { fs, path, x, self, dep, peer, optional };',
          '',
        ].join('\n'),
        'dist/local.mjs': 'export const x = 1;\n',
      },
    );
    expect(auditPackage(dir)).toMatchObject({ undeclared: [], localPaths: [], tooling: [] });
    expect(() => assertPackedClean(dir)).not.toThrow();
  });

  it('G8 require.resolve, import.meta.resolve and a createRequire result are runtime imports, a literal only', () => {
    const dir = packageFolder({ dependencies: { declared: '1.0.0' } }, {
      'dist/a.mjs': "export const where = require.resolve('ghost-resolve');\n",
      'dist/b.mjs': "export const where = import.meta.resolve('ghost-meta');\n",
      'dist/c.mjs': "import { createRequire } from 'node:module';\nconst load = createRequire(import.meta.url);\nexport const x = load('ghost-alias');\nexport const y = load.resolve('ghost-alias-resolve');\nexport const z = load('declared');\n",
      'dist/d.mjs': "import * as mod from 'node:module';\nconst load = mod.createRequire(import.meta.url);\nexport const x = load('ghost-namespace');\n",
      'dist/e.mjs': "const name = 'ghost-variable';\nexport const a = require.resolve(name);\nexport const b = import.meta.resolve(name);\nexport const c = other('ghost-other');\n",
    });
    expect(auditPackage(dir).undeclared).toEqual([
      { file: 'dist/a.mjs', specifier: 'ghost-resolve' },
      { file: 'dist/b.mjs', specifier: 'ghost-meta' },
      { file: 'dist/c.mjs', specifier: 'ghost-alias' },
      { file: 'dist/c.mjs', specifier: 'ghost-alias-resolve' },
      { file: 'dist/d.mjs', specifier: 'ghost-namespace' },
    ]);
  });

  it('B2 a package name inside a string or a template is not an import', () => {
    const dir = packageFolder({}, {
      'dist/index.mjs': "export const hint = \"import { plugin } from '@djodjonx/neosyringe/plugin'\";\nexport const tpl = `require('ghost')`;\n",
    });
    expect(auditPackage(dir).undeclared).toEqual([]);
  });

  it('B2 a local absolute path in any packed file is refused', () => {
    const cases: [string, string][] = [
      ['dist/index.mjs', "export const where = '/Users/someone/project/src/index.ts';\n"],
      ['dist/index.d.ts', '// declared in /home/runner/work/repo/repo/src/index.ts\nexport {};\n'],
      ['dist/index.mjs.map', '{"version":3,"sources":["C:\\\\Users\\\\dev\\\\repo\\\\src\\\\index.ts"]}\n'],
      ['dist/manifest.json', '{"root":"/private/var/folders/xy/T/build"}\n'],
      ['dist/tmp.mjs', "export const dir = '/tmp/build-cache/out';\n"],
      ['dist/root.mjs', "export const dir = `/root/work/src`;\n"],
      ['dist/opt.mjs', 'export const dir = "/opt/ci/checkout";\n'],
    ];
    for (const [file, text] of cases) {
      const dir = packageFolder({}, { [file]: text });
      expect(auditPackage(dir).localPaths, file).toEqual([{ file, line: file.endsWith('.d.ts') ? 1 : 1 }]);
      expect(refusalOf(() => assertPackedClean(dir)), file).toEqual({
        code: 'LOCAL_PATH',
        message: `local path in ${file}:1`,
      });
    }
    const second = packageFolder({}, { 'dist/index.mjs': "export const a = 1;\nexport const b = '/Users/someone/x';\n" });
    expect(auditPackage(second).localPaths).toEqual([{ file: 'dist/index.mjs', line: 2 }]);
  });

  it('B2 a relative path and a documented folder name are not a local path', () => {
    const dir = packageFolder({}, {
      'dist/index.mjs.map': '{"version":3,"sources":["../src/index.ts"]}\n',
      'README.md': 'Put your files in `src/` and run `pnpm build`.\n',
      'dist/other.mjs': "export const a = 'https://example.test/opt/docs/tmp/x';\nexport const b = 'src/tmp/cache';\n",
    });
    expect(auditPackage(dir).localPaths).toEqual([]);
  });

  it('B2 a tooling import is refused even when the manifest declares it', () => {
    const dir = packageFolder({ dependencies: { esbuild: '1.0.0' }, peerDependencies: { vite: '>=5' } }, {
      'dist/index.mjs': "import { build } from 'esbuild';\nimport { createServer } from 'vite/client';\nexport { build, createServer };\n",
    });
    expect(auditPackage(dir).tooling).toEqual([
      { file: 'dist/index.mjs', specifier: 'esbuild' },
      { file: 'dist/index.mjs', specifier: 'vite/client' },
    ]);
    expect(auditPackage(dir).undeclared).toEqual([]);
    expect(refusalOf(() => assertPackedClean(dir))).toEqual({
      code: 'TOOLING_IMPORT',
      message: 'tooling import: esbuild in dist/index.mjs',
    });
  });

  it('B2 the tooling list names the build, test and docs tools of the repository', () => {
    expect([...TOOLING].sort()).toEqual([
      '@rspack/core',
      'esbuild',
      'husky',
      'oxlint',
      'rollup',
      'tsdown',
      'verdaccio',
      'vite',
      'vitepress',
      'vitest',
      'webpack',
    ]);
  });

  it('B2 the doctor probe of the real CLI archive passes by its named exception, and is refused without it', async () => {
    const cli = (await realArchives()).find((item) => item.name === 'cli');
    if (cli === undefined) throw new Error('no archive for packages/cli');
    const file = 'dist/index.mjs';
    // `neosyringe-check build` imports the plugin: it is a declared dependency of the CLI now. The probe still resolves it by name.
    expect(auditPackage(cli.folder).excepted).toEqual([
      { file, specifier: 'esbuild', reason: DOCTOR_REASON },
      { file, specifier: '@djodjonx/neosyringe-plugin', reason: DOCTOR_REASON },
    ]);
    const bare = auditPackage(cli.folder, { exceptions: [] });
    expect(bare.tooling).toEqual([{ file, specifier: 'esbuild' }]);
    expect(bare.undeclared).toEqual([]);
    expect(refusalOf(() => assertPackedClean(cli.folder, { exceptions: [] })).code).toBe('TOOLING_IMPORT');
    expect(AUDIT_EXCEPTIONS.map((item) => item.package)).toEqual(['@djodjonx/neosyringe-cli']);
  });

  describe('B2 the exception of the doctor probe is narrow', () => {
    const probe = [
      "import { createRequire } from 'node:module';",
      "const fromProject = createRequire(process.cwd() + '/probe.cjs');",
      "export const bundler = fromProject.resolve('esbuild');",
      "export const plugin = fromProject(fromProject.resolve('@djodjonx/neosyringe-plugin'));",
      '',
    ].join('\n');
    const cliManifest = { name: '@djodjonx/neosyringe-cli' };

    it('B2 the named package reaching those two specifiers through createRequire is let through and listed', () => {
      const dir = packageFolder(cliManifest, { 'dist/index.mjs': probe });
      const audit = auditPackage(dir);
      expect(audit.tooling).toEqual([]);
      expect(audit.undeclared).toEqual([]);
      expect(audit.excepted.map((item) => item.specifier)).toEqual(['esbuild', '@djodjonx/neosyringe-plugin']);
      expect(() => assertPackedClean(dir)).not.toThrow();
    });

    it('B2 the same specifiers in another package are refused', () => {
      const dir = packageFolder({ name: '@acme/pkg' }, { 'dist/index.mjs': probe });
      const audit = auditPackage(dir);
      expect(audit.tooling).toEqual([{ file: 'dist/index.mjs', specifier: 'esbuild' }]);
      expect(audit.undeclared).toEqual([{ file: 'dist/index.mjs', specifier: '@djodjonx/neosyringe-plugin' }]);
      expect(audit.excepted).toEqual([]);
      expect(refusalOf(() => assertPackedClean(dir)).code).toBe('UNDECLARED_IMPORT');
    });

    it('B2 a static import of esbuild in the named package is refused', () => {
      const dir = packageFolder(cliManifest, { 'dist/index.mjs': "import { build } from 'esbuild';\nexport { build };\n" });
      expect(auditPackage(dir).tooling).toEqual([{ file: 'dist/index.mjs', specifier: 'esbuild' }]);
      expect(refusalOf(() => assertPackedClean(dir))).toEqual({ code: 'TOOLING_IMPORT', message: 'tooling import: esbuild in dist/index.mjs' });
    });

    it('B2 a static import beside the createRequire one does not hide behind it', () => {
      const dir = packageFolder(cliManifest, { 'dist/index.mjs': `import 'esbuild';\n${probe}` });
      expect(auditPackage(dir).tooling).toEqual([{ file: 'dist/index.mjs', specifier: 'esbuild' }]);
    });

    it('B2 a plain require of esbuild in the named package is refused', () => {
      const dir = packageFolder(cliManifest, { 'dist/index.cjs': "module.exports = require('esbuild');\n" });
      expect(auditPackage(dir).tooling).toEqual([{ file: 'dist/index.cjs', specifier: 'esbuild' }]);
    });

    it('B2 another specifier through createRequire in the named package is refused', () => {
      const dir = packageFolder(cliManifest, {
        'dist/index.mjs': "import { createRequire } from 'node:module';\nconst r = createRequire(import.meta.url);\nexport const v = r.resolve('vite');\nexport const g = r.resolve('ghost');\n",
      });
      const audit = auditPackage(dir);
      expect(audit.tooling).toEqual([{ file: 'dist/index.mjs', specifier: 'vite' }]);
      expect(audit.undeclared).toEqual([{ file: 'dist/index.mjs', specifier: 'ghost' }]);
    });
  });

  for (const name of REAL_PACKAGES) {
    it(`B2 the real archive of ${name} is clean`, async () => {
      const audit = await realAudit(name);
      expect(audit.scanned.scripts).toBeGreaterThan(0);
      expect(audit).toMatchObject({ undeclared: [], localPaths: [], tooling: [] });
    });

    it(`B2 the real archive of ${name} passes assertPackedClean`, async () => {
      const { folder } = await realArchive(name);
      expect(() => assertPackedClean(folder)).not.toThrow();
    });
  }

  // After the tests of each package: run with them, it reads audits that are already made.
  it('B2 the real archives are at least 6 and the audit read their imports', async () => {
    const packages = await realArchives();
    expect(packages.length).toBeGreaterThanOrEqual(6);
    let imports = 0;
    for (const { name } of packages) imports += (await realAudit(name)).scanned.imports;
    // The runtime package imports nothing, so the count is read over all of them.
    expect(imports).toBeGreaterThan(0);
  });
});
