import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { packOnce } from '../../scripts/ci/lib/candidate.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const script = path.join(root, 'scripts/ci/check-dist.mjs');

function run(target: string) {
  return spawnSync(process.execPath, [script, target], { cwd: root, encoding: 'utf8' });
}

describe('check-dist', () => {
  it('passes on the built repo', () => {
    const result = run(root);
    const output = `${result.stdout}\n${result.stderr}`;
    expect(result.status).toBe(0);
    expect(output).not.toContain('check-dist warning');
    expect(existsSync(path.join(root, 'scripts/ci/check-dist-allowlist.json'))).toBe(false);
  });

  it('fails when a declared bin entry is absent', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'neosyringe-dist-miss-'));
    try {
      writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
        name: 'bin-only',
        bin: { tool: 'dist/index.mjs' },
      }));
      expect(run(dir).status).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('fails when an unlisted package omits a root index', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'neosyringe-dist-unlisted-'));
    try {
      writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
        name: 'unlisted-root',
        main: 'dist/index.cjs',
      }));
      const result = run(dir);
      const output = `${result.stdout}\n${result.stderr}`;
      expect(result.status).toBe(1);
      expect(output).toContain(`missing dist entry: ${path.join(dir, 'dist/index.cjs')}`);
      expect(output).not.toContain('TypeError');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('skips a private package whose entry is absent', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'neosyringe-dist-private-'));
    try {
      writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
        name: 'private-extension',
        private: true,
        main: 'dist/extension.js',
      }));
      expect(run(dir).status).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  function writeExportPackage(name: string, entry: Record<string, unknown>): string {
    const dir = mkdtempSync(path.join(tmpdir(), 'neosyringe-dist-types-'));
    const files = new Set<string>();
    function collect(node: unknown) {
      if (typeof node === 'string' && node.startsWith('.')) files.add(node);
      else if (node && typeof node === 'object') {
        for (const value of Object.values(node)) collect(value);
      }
    }
    collect(entry);
    writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name, exports: { '.': entry } }));
    for (const rel of files) {
      const file = path.join(dir, ...rel.split('/'));
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, '');
    }
    return dir;
  }

  it('fails when require.types is an ES module declaration', () => {
    const dir = writeExportPackage('cjs-esm-types', {
      require: { types: './dist/index.d.mts', default: './dist/index.cjs' },
    });
    try {
      const result = run(dir);
      const output = `${result.stdout}\n${result.stderr}`;
      expect(result.status).toBe(1);
      expect(output).toContain('types of cjs-esm-types . (require) do not match its module format');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('fails when import.types is a CommonJS declaration', () => {
    const bad = writeExportPackage('esm-cjs-types', {
      import: { types: './dist/index.d.cts', default: './dist/index.mjs' },
    });
    const good = writeExportPackage('matched-types', {
      import: { types: './dist/index.d.mts', default: './dist/index.mjs' },
      require: { types: './dist/index.d.cts', default: './dist/index.cjs' },
    });
    try {
      const result = run(bad);
      const output = `${result.stdout}\n${result.stderr}`;
      expect(result.status).toBe(1);
      expect(output).toContain('types of esm-cjs-types . (import) do not match its module format');
      expect(run(good).status).toBe(0);
    } finally {
      rmSync(bad, { recursive: true, force: true });
      rmSync(good, { recursive: true, force: true });
    }
  });

  it('fails when a flat map sends require to an ES module declaration', () => {
    const flat = writeExportPackage('flat-esm-types', {
      types: './dist/index.d.mts',
      import: './dist/index.mjs',
      require: './dist/index.cjs',
    });
    const lsp = writeExportPackage('flat-cjs-types', {
      types: './dist/index.d.cts',
      require: './dist/index.cjs',
    });
    try {
      const result = run(flat);
      const output = `${result.stdout}\n${result.stderr}`;
      expect(result.status).toBe(1);
      expect(output).toContain('types of flat-esm-types . (require) do not match its module format');
      expect(run(lsp).status).toBe(0);
    } finally {
      rmSync(flat, { recursive: true, force: true });
      rmSync(lsp, { recursive: true, force: true });
    }
  });

  it('fails when a flat map sends import to a CommonJS declaration', () => {
    const flat = writeExportPackage('flat-cjs-import-types', {
      types: './dist/index.d.cts',
      import: './dist/index.mjs',
      require: './dist/index.cjs',
    });
    try {
      const result = run(flat);
      const output = `${result.stdout}\n${result.stderr}`;
      expect(result.status).toBe(1);
      expect(output).toContain('types of flat-cjs-import-types . (import) do not match its module format');
    } finally {
      rmSync(flat, { recursive: true, force: true });
    }
  });
});

const REPOSITORY_URL = 'git+https://github.com/djodjonx/neosyringe.git';
const HOMEPAGE = 'https://djodjonx.github.io/neosyringe/';
const BUGS_URL = 'https://github.com/djodjonx/neosyringe/issues';
const PUBLISHED = ['neosyringe', 'core', 'unplugin', 'cli', 'lsp', 'ui'] as const;
const workspaces: string[] = [];

afterEach(() => {
  for (const dir of workspaces.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function workspace(rootManifest: Record<string, unknown>, packages: Record<string, Record<string, unknown>>): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'neosyringe-dist-prov-'));
  workspaces.push(dir);
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify(rootManifest));
  for (const [folder, manifest] of Object.entries(packages)) {
    const pkgDir = path.join(dir, 'packages', folder);
    mkdirSync(pkgDir, { recursive: true });
    writeFileSync(path.join(pkgDir, 'package.json'), JSON.stringify(manifest));
  }
  return dir;
}

function publishedFields(directory = 'packages/x'): Record<string, unknown> {
  return {
    name: 'x',
    homepage: HOMEPAGE,
    bugs: { url: BUGS_URL },
    engines: { node: '>=22' },
    repository: { type: 'git', url: REPOSITORY_URL, directory },
  };
}

const rootWithRepository = {
  name: 'root',
  repository: { type: 'git', url: REPOSITORY_URL },
};

describe('published manifest provenance', () => {
  it("real repository passes with the six manifests' fields", () => {
    const result = run(root);
    expect(result.status, result.stderr).toBe(0);
    for (const dir of PUBLISHED) {
      const pkg = JSON.parse(readFileSync(path.join(root, 'packages', dir, 'package.json'), 'utf8')) as {
        repository: { type: string; url: string; directory: string };
        homepage: string;
        bugs: { url: string };
        engines: { node: string };
      };
      expect(pkg.repository).toEqual({ type: 'git', url: REPOSITORY_URL, directory: `packages/${dir}` });
      expect(pkg.homepage).toBe(HOMEPAGE);
      expect(pkg.bugs.url).toBe(BUGS_URL);
      expect(pkg.engines.node).toBe(dir === 'unplugin' ? '>=22.12.0' : '>=22');
    }
  });

  it('the plugin manifest declares engines.node >=22.12.0 and the five others >=22', () => {
    for (const dir of PUBLISHED) {
      const pkg = JSON.parse(readFileSync(path.join(root, 'packages', dir, 'package.json'), 'utf8')) as { engines: { node: string } };
      expect(pkg.engines.node, dir).toBe(dir === 'unplugin' ? '>=22.12.0' : '>=22');
    }
    const result = run(root);
    expect(result.status, result.stderr).toBe(0);
  });

  it('missing repository fails and names the package', () => {
    const { repository: _repository, ...withoutRepository } = publishedFields();
    const missing = run(workspace(rootWithRepository, { x: withoutRepository }));
    expect(missing.status).toBe(1);
    expect(missing.stderr).toContain(`x: repository must be ${REPOSITORY_URL} with directory packages/x`);

    const namelessRoot = run(workspace({ name: 'root' }, { x: publishedFields() }));
    expect(namelessRoot.status).toBe(1);
    expect(namelessRoot.stderr).toContain('root: missing repository.url');
  });

  it('wrong url and wrong directory fail; correct passes', () => {
    const wrongUrl = publishedFields();
    wrongUrl.repository = { type: 'git', url: 'git+https://github.com/other/neosyringe.git', directory: 'packages/x' };
    const wrongDirectory = publishedFields('packages/elsewhere');
    const correct = publishedFields();
    const message = `x: repository must be ${REPOSITORY_URL} with directory packages/x`;
    const urlResult = run(workspace(rootWithRepository, { x: wrongUrl }));
    const directoryResult = run(workspace(rootWithRepository, { x: wrongDirectory }));
    expect(urlResult.status).toBe(1);
    expect(urlResult.stderr).toContain(message);
    expect(directoryResult.status).toBe(1);
    expect(directoryResult.stderr).toContain(message);
    expect(run(workspace(rootWithRepository, { x: correct })).status).toBe(0);
  });

  it('missing homepage, bugs or engines.node fails', () => {
    for (const field of ['homepage', 'bugs', 'engines'] as const) {
      const manifest = publishedFields();
      delete manifest[field];
      const result = run(workspace(rootWithRepository, { x: manifest }));
      const label = field === 'bugs' ? 'bugs.url' : field === 'engines' ? 'engines.node' : 'homepage';
      expect(result.status, label).toBe(1);
      expect(result.stderr).toContain(`x: missing ${label}`);
    }
  });

  it('ui archive ships a README and the root is private', () => {
    const dest = mkdtempSync(path.join(tmpdir(), 'neosyringe-ui-pack-'));
    workspaces.push(dest);
    const packed = packOnce(path.join(root, 'packages/ui'), dest);
    const listed = spawnSync('tar', ['-tzf', packed.tarball], { encoding: 'utf8' });
    expect(listed.status, listed.stderr).toBe(0);
    expect(listed.stdout.split('\n')).toContain('package/README.md');
    const rootManifest = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')) as { private: boolean };
    expect(rootManifest.private).toBe(true);
  });
});
