// The check of the official templates and its committed projects: no network, no browser.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  pinnedTemplate, productManifests, runTemplates, staleProducts, type TemplateContext, type TemplateSpec,
} from '../../scripts/ci/lib/official-templates.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PINNED = path.join(root, 'tests/templates/pinned');
const PROJECTS = ['vanilla-ts', 'react-ts', 'vue-ts', 'nest'];
const PRODUCT = '@djodjonx/';

const VANILLA: TemplateSpec = { name: 'vanilla-ts', kind: 'vite', generator: 'create-vite', entry: 'src/main.ts' };
const NEST: TemplateSpec = { name: 'nest', kind: 'nest', generator: '@nestjs/cli' };

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  dirs.length = 0;
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function record(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}

function json(file: string): Record<string, unknown> {
  return record(JSON.parse(readFileSync(file, 'utf8')));
}

function write(dir: string, file: string, content: unknown): void {
  mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  writeFileSync(path.join(dir, file), typeof content === 'string' ? content : JSON.stringify(content));
}

/** A folder outside the repository with a pinned folder of its own; npm stays offline. */
function fixture(): TemplateContext {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-templates-ci-')));
  dirs.push(dir);
  const pinnedDir = path.join(dir, 'pinned');
  write(pinnedDir, 'versions.json', { 'vanilla-ts': 'create-vite@9.4.2', nest: '@nestjs/cli@12.1.0' });
  mkdirSync(path.join(dir, 'archives'));
  return {
    repo: root, pinnedDir, work: path.join(dir, 'work'), archives: path.join(dir, 'archives'),
    browser: () => Promise.reject(new Error('no browser in this suite')), env: { npm_config_offline: 'true' },
  };
}

/** A project `npm ci` refuses: its lockfile holds TypeScript and not the Vite its package.json asks for. */
function broken(context: TemplateContext): void {
  const dir = path.join(context.pinnedDir, 'vanilla-ts');
  write(dir, 'package.json', { name: 'vanilla-ts', version: '1.0.0', devDependencies: { vite: '^8.4.5' } });
  write(dir, 'package-lock.json', {
    name: 'vanilla-ts', version: '1.0.0', lockfileVersion: 3,
    packages: { '': { name: 'vanilla-ts', version: '1.0.0' }, 'node_modules/typescript': { version: '7.1.2', dev: true } },
  });
}

/** A Nest project with no registry dependency: it installs, builds and answers GET /cats. */
function healthy(context: TemplateContext): void {
  const dir = path.join(context.pinnedDir, 'nest');
  const manifest = { name: 'nest', version: '1.0.0', scripts: { build: 'node build.mjs' }, devDependencies: { typescript: 'file:vendor/typescript' } };
  write(dir, 'package.json', manifest);
  write(dir, 'vendor/typescript/package.json', { name: 'typescript', version: '9.9.9' });
  write(dir, 'package-lock.json', {
    name: 'nest', version: '1.0.0', lockfileVersion: 3,
    packages: {
      '': { name: 'nest', version: '1.0.0', devDependencies: manifest.devDependencies },
      'node_modules/typescript': { resolved: 'vendor/typescript', link: true },
      'vendor/typescript': { name: 'typescript', version: '9.9.9', dev: true },
    },
  });
  const server = "require('node:http').createServer((q, r) => r.end('[]')).listen(process.env.PORT, '127.0.0.1')";
  write(dir, 'build.mjs', `import { mkdirSync, writeFileSync } from 'node:fs';\nmkdirSync('dist', { recursive: true });\nwriteFileSync('dist/main.js', ${JSON.stringify(server)});\n`);
}

async function runBoth(): Promise<{ status: number; output: string }> {
  const context = fixture();
  broken(context);
  healthy(context);
  const lines: string[] = [];
  const status = await runTemplates([pinnedTemplate(VANILLA, context), pinnedTemplate(NEST, context)], { log: (line) => lines.push(line) });
  return { status, output: lines.join('\n') };
}

/** The committed files of one pinned project, as paths below it. */
function committed(project: string): string[] {
  const dir = path.join(PINNED, project);
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)))
    .filter((file) => !file.startsWith('node_modules'));
}

function lockEntries(project: string): [string, Record<string, unknown>][] {
  const file = path.join(PINNED, project, 'package-lock.json');
  if (!existsSync(file)) return [];
  return Object.entries(record(json(file).packages)).filter(([key]) => key !== '').map(([key, entry]) => [key, record(entry)]);
}

/** The package name of a lockfile key: what follows its last `node_modules/`. */
const nameOf = (key: string): string => key.slice(key.lastIndexOf('node_modules/') + 'node_modules/'.length);

describe('official templates', () => {
  it('an install failure fails the run', { timeout: 120_000 }, async () => {
    const { status, output } = await runBoth();
    expect(status, output).toBe(1);
    expect(output).toMatch(/vanilla-ts: FAILED\nnpm ci[\s\S]*vite/);
    expect(output).toContain('nest: passed');
    expect(output).toContain('Failed templates: vanilla-ts');
  });

  it('versions print on success and install failure', { timeout: 120_000 }, async () => {
    const { output } = await runBoth();
    // Not installed: TypeScript from the lockfile, Vite from package.json.
    expect(output).toContain('vanilla-ts: template create-vite@9.4.2, TypeScript 7.1.2, Vite ^8.4.5');
    // Installed, and no CLI anywhere.
    expect(output).toContain('nest: template @nestjs/cli@12.1.0, CLI unknown, TypeScript 9.9.9');
  });

  it('each pinned project locks third parties', () => {
    for (const project of PROJECTS) {
      const entries = lockEntries(project);
      expect(entries.length, `${project}: no lockfile`).toBeGreaterThan(5);
      const names = new Set(entries.map(([key]) => nameOf(key)));
      const manifest = json(path.join(PINNED, project, 'package.json'));
      const asked = [...Object.keys(record(manifest.dependencies)), ...Object.keys(record(manifest.devDependencies))];
      expect(asked.filter((name) => !names.has(name)), `${project}: not in the lockfile`).toEqual([]);
      for (const [key, entry] of entries) {
        // Every platform binding too: the lockfile written on one system installs on the CI.
        expect(Object.keys(record(entry.optionalDependencies)).filter((name) => !names.has(name)), `${project}: ${key}`).toEqual([]);
        if (nameOf(key).startsWith(PRODUCT) || entry.inBundle === true) continue;
        expect(entry.version, `${project}: ${key}`).toEqual(expect.stringMatching(/^\d+\./));
        expect(entry.resolved, `${project}: ${key}`).toEqual(expect.stringMatching(/^https:\/\/registry\.npmjs\.org\//));
        expect(entry.integrity, `${project}: ${key}`).toEqual(expect.stringMatching(/^sha(1|512)-/));
      }
    }
  });

  it('no pinned file holds a product version', () => {
    for (const project of PROJECTS) {
      const files = committed(project);
      expect(files, project).toContain('package-lock.json');
      for (const file of files) {
        const text = readFileSync(path.join(PINNED, project, file), 'utf8');
        expect(text, `${project}/${file}: versioned archive name`).not.toMatch(/djodjonx-neosyringe[a-z-]*-\d+\.\d+/);
      }
      const manifest = json(path.join(PINNED, project, 'package.json'));
      for (const field of ['dependencies', 'devDependencies', 'overrides']) {
        for (const [name, spec] of Object.entries(record(manifest[field]))) {
          if (name.startsWith(PRODUCT)) expect(spec, `${project}: ${field} ${name}`).toMatch(/^(file:\.\.\/archives\/djodjonx-neosyringe[a-z-]*\.tgz|\$@djodjonx\/[a-z-]+)$/);
        }
      }
      const products = lockEntries(project).filter(([key]) => nameOf(key).startsWith(PRODUCT));
      expect(products.length, `${project}: no product in the lockfile`).toBeGreaterThan(1);
      for (const [key, entry] of products) {
        expect({ version: entry.version, integrity: entry.integrity }, `${project}: ${key}`).toEqual({ version: undefined, integrity: undefined });
      }
      // A product another one depends on needs an override, else `npm ci` asks the registry for it.
      const needed = products.flatMap(([, entry]) => [...Object.keys(record(entry.dependencies)), ...Object.keys(record(entry.peerDependencies))])
        .filter((name) => name.startsWith(PRODUCT));
      expect(needed.length, project).toBeGreaterThan(0);
      expect(needed.filter((name) => record(manifest.overrides)[name] === undefined), `${project}: no override`).toEqual([]);
    }
  });

  it('stale product dependencies in a lockfile fail', async () => {
    const manifests = productManifests(root);
    expect(lockEntries('vanilla-ts').length, 'no pinned lockfile').toBeGreaterThan(0);
    const lock = json(path.join(PINNED, 'vanilla-ts/package-lock.json'));
    expect(staleProducts(lock, manifests)).toEqual([]);
    const released = Object.fromEntries(Object.entries(manifests).map(([name, manifest]) => [name, { ...manifest, version: '99.0.0' }]));
    expect(staleProducts(lock, released)).toEqual([]);

    // The run of the pinned project refuses it before `npm ci`, which would exit 0 and leave the new dependency out.
    const context = fixture();
    const dir = path.join(context.pinnedDir, 'vanilla-ts');
    write(dir, 'package.json', { name: 'vanilla-ts', version: '1.0.0' });
    write(dir, 'package-lock.json', {
      lockfileVersion: 3,
      packages: { '': {}, 'node_modules/@djodjonx/neosyringe-ui': { dependencies: { 'left-pad': '^1.0.0' } } },
    });
    const lines: string[] = [];
    expect(await runTemplates([pinnedTemplate(VANILLA, context)], { log: (line) => lines.push(line) })).toBe(1);
    const output = lines.join('\n');
    expect(output).toContain('@djodjonx/neosyringe-ui: dependencies differ from the package.json of the checkout: left-pad is only in the lockfile, @djodjonx/neosyringe-core is missing from the lockfile');
  });

  it('pinned Nest matches the recipe includes', () => {
    const page = readFileSync(path.join(root, 'docs/recipes/nestjs.md'), 'utf8');
    const files = [...page.matchAll(/^<<<\s+@\/\.\.\/examples\/nestjs\/([^\s#{]+)/gm)].map((match) => match[1] ?? '');
    expect(files.length).toBeGreaterThan(5);
    for (const file of files) {
      const pinned = path.join(PINNED, 'nest', file);
      expect(existsSync(pinned), `${file} is not in the pinned project`).toBe(true);
      expect(readFileSync(pinned, 'utf8'), file).toBe(readFileSync(path.join(root, 'examples/nestjs', file), 'utf8'));
    }
  });
});
