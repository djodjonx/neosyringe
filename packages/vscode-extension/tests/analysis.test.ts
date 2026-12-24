import { Worker } from 'node:worker_threads';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, expect, it } from 'vitest';
import { selectBinding } from '@djodjonx/neosyringe-core/context';
import { analyseProject, analyseProjects, discoverTsconfigs } from '../src/analysis';

/**
 * Unit tests call `analyseProject` on real files. The Date case also runs the built worker.
 */

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const workerFile = path.join(repoRoot, 'packages/vscode-extension/dist/analysisWorker.js');
const scratch: string[] = [];

const CASE_TWO = {
  compilerOptions: {
    target: 'ES2022',
    module: 'ESNext',
    moduleResolution: 'Bundler',
    strict: true,
    skipLibCheck: true,
    types: [] as string[],
    noEmit: true,
    lib: ['ES2022'],
  },
  include: ['src'],
};

const DATE_CONTAINER = [
  "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
  'export class Service { constructor(public started: Date) {} }',
  'export const container = defineBuilderConfig({ injections: [',
  '  { token: Date, provider: () => new Date(), dependencies: [] },',
  '  { token: Service },',
  '] });',
  '',
].join('\n');

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function temp(prefix: string): string {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), prefix)));
  scratch.push(dir);
  return dir;
}

function slash(file: string): string {
  return file.replaceAll('\\', '/');
}

function write(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

function project(root: string, source: string, config: unknown = CASE_TWO): string {
  const tsconfig = path.join(root, 'tsconfig.json');
  write(tsconfig, `${JSON.stringify(config, null, 2)}\n`);
  write(path.join(root, 'src', 'container.ts'), source);
  return tsconfig;
}

it('analyseProject names the error of a project whose analysis throws', () => {
  const root = temp('neo-throw-');
  const pkg = path.join(root, 'pkg');
  const tsconfig = path.join(pkg, 'tsconfig.json');
  write(tsconfig, `${JSON.stringify(CASE_TWO, null, 2)}\n`);
  write(path.join(pkg, 'src', 'container.ts'), [
    "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
    'defineBuilderConfig({ injections: [] });',
    '',
  ].join('\n'));
  const result = analyseProject(tsconfig, root);
  expect('error' in result).toBe(true);
  if (!('error' in result)) return;
  expect(result.error).toContain('must be assigned to a variable');
  expect(result.projectName).toBe('pkg');
}, 20_000);

it('an invalid tsconfig is an error', () => {
  const root = temp('neo-bad-config-');
  const tsconfig = project(root, 'export const value = 1;\n', {
    compilerOptions: { target: 'not-a-target' },
    include: ['src'],
  });
  const result = analyseProject(tsconfig, root);
  expect('error' in result && result.error.toLowerCase().includes('target')).toBe(true);
}, 20_000);

it('an empty project is not an analysis error', () => {
  const root = temp('neo-empty-');
  const tsconfig = path.join(root, 'tsconfig.json');
  write(tsconfig, `${JSON.stringify({
    compilerOptions: { target: 'ES2022', noEmit: true },
    include: ['src'],
  })}\n`);
  const result = analyseProject(tsconfig, root);
  expect('error' in result).toBe(false);
  if ('error' in result) return;
  expect(result.fileNames).toEqual([]);
  expect(result.projectName).toBe(path.basename(root));
}, 20_000);

it('analyseProject returns two nodes for a Service that takes a Date', () => {
  const root = temp('neo-date-src-');
  const tsconfig = project(root, DATE_CONTAINER);
  const result = analyseProject(tsconfig, root);
  expect('containers' in result).toBe(true);
  if (!('containers' in result)) return;
  expect(result.containers).toHaveLength(1);
  expect(result.containers[0]?.registrations).toHaveLength(2);
  expect(result.fileNames.map(slash)).toContain(slash(path.join(root, 'src', 'container.ts')));
}, 20_000);

it('discoverTsconfigs skips node_modules', () => {
  const root = temp('neo-walk-');
  write(path.join(root, 'tsconfig.json'), '{}\n');
  write(path.join(root, 'node_modules', 'pkg', 'tsconfig.json'), '{}\n');
  const found = discoverTsconfigs(root).map(slash);
  expect(found.some((file) => file.includes('/node_modules/'))).toBe(false);
  expect(found).toContain(slash(path.join(root, 'tsconfig.json')));
});

it('discoverTsconfigs stops at depth 6', () => {
  const root = temp('neo-depth-');
  const kept = path.join(root, '1', '2', '3', '4', '5', '6', 'tsconfig.json');
  const dropped = path.join(root, '1', '2', '3', '4', '5', '6', '7', 'tsconfig.json');
  write(kept, '{}\n');
  write(dropped, '{}\n');
  const found = discoverTsconfigs(root).map(slash);
  expect(found).toContain(slash(kept));
  expect(found).not.toContain(slash(dropped));
});

it('the built worker analyses a Date token', async () => {
  const root = temp('neo-date-worker-');
  const tsconfig = project(root, DATE_CONTAINER);
  const worker = new Worker(workerFile);
  try {
    const answer: unknown = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('worker timed out')), 15_000);
      worker.once('message', (value) => {
        clearTimeout(timer);
        resolve(value);
      });
      worker.once('error', (error) => {
        clearTimeout(timer);
        reject(error);
      });
      worker.postMessage({ id: 1, workspaceRoot: root, tsconfigs: [tsconfig] });
    });
    expect(isAnswer(answer)).toBe(true);
    if (!isAnswer(answer)) return;
    const result = answer.results[0];
    expect(result !== undefined && 'containers' in result).toBe(true);
    if (result === undefined || !('containers' in result)) return;
    expect(result.containers).toHaveLength(1);
    expect(result.containers[0]?.registrations).toHaveLength(2);
  } finally {
    await worker.terminate();
  }
}, 20_000);

interface WorkerSuccess {
  containers: { registrations: unknown[] }[];
}

interface WorkerAnswer {
  id: number;
  results: Array<WorkerSuccess | { error: string }>;
}

function isAnswer(value: unknown): value is WorkerAnswer {
  if (typeof value !== 'object' || value === null) return false;
  if (!('id' in value) || !('results' in value)) return false;
  return typeof value.id === 'number' && Array.isArray(value.results);
}

it('analyseProject lists the analyzer errors of a project and still returns its containers', () => {
  const root = temp('neo-missing-');
  const source = [
    "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
    'export class Missing {}',
    'export class Service { constructor(public readonly dep: Missing) {} }',
    'export const container = defineBuilderConfig({ injections: [{ token: Service }] });',
    '',
  ].join('\n');
  const tsconfig = project(root, source);
  const result = analyseProject(tsconfig, root);
  expect('error' in result).toBe(false);
  if ('error' in result) return;
  expect(result.containers).toHaveLength(1);
  const start = source.indexOf('token: Service');
  expect(result.errors).toEqual([{
    code: 'NEO_MISSING_PROVIDER',
    severity: 'error',
    message: "Missing injection: 'Missing' required by 'Service' is not registered in this builder nor its parents/extends",
    file: slash(path.join(root, 'src', 'container.ts')),
    line: 4,
    column: source.split('\n')[3]!.indexOf('token: Service') + 1,
    start,
    end: start + 'token: Service'.length,
  }]);
}, 20_000);

it('analyseProject tells a dependency the parent provides from one nobody provides', () => {
  const root = temp('neo-unresolved-');
  const tsconfig = project(root, [
    "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
    'export class Pool {}',
    'export class Audit {}',
    'export class Service { constructor(public readonly pool: Pool, public readonly audit: Audit) {} }',
    'export const app = defineBuilderConfig({ injections: [{ token: Pool }] });',
    'export const requests = defineBuilderConfig({ useContainer: app, injections: [{ token: Service }] });',
    '',
  ].join('\n'));
  const result = analyseProject(tsconfig, root);
  expect('error' in result).toBe(false);
  if ('error' in result) return;
  const unresolved = result.containers.map((graph) => [
    graph.name,
    graph.unresolved.map((token) => token.replace(/_[a-f0-9]{8}$/, '')),
  ]);
  expect(unresolved).toEqual([['app', []], ['requests', ['Audit']]]);
}, 20_000);

it('analyseProject lists no error for a clean project', () => {
  const root = temp('neo-clean-');
  const tsconfig = project(root, DATE_CONTAINER);
  const result = analyseProject(tsconfig, root);
  expect('error' in result).toBe(false);
  if ('error' in result) return;
  expect(result.errors).toEqual([]);
}, 20_000);

it('analyseProject names why a TypeScript version is refused', () => {
  const root = temp('neo-unsupported-');
  const tsconfig = project(root, DATE_CONTAINER);
  const refused = selectBinding({ version: '7.0.2' });
  expect('unsupported' in refused).toBe(true);
  if (!('unsupported' in refused)) return;
  const result = analyseProject(tsconfig, root, undefined, refused);
  expect('error' in result && result.error).toBe(refused.unsupported);
  if (!('error' in result)) return;
  expect(result.errors).toEqual([]);
}, 20_000);

/** A root tsconfig of the Vite and Nuxt templates: no file of its own, one project per side. */
function sides(root: string, references: readonly string[]): void {
  write(path.join(root, 'tsconfig.json'), JSON.stringify({ files: [], references: references.map((reference) => ({ path: reference })) }));
}

const container = (name: string): string => `import { defineBuilderConfig } from '@djodjonx/neosyringe';\nexport class ${name} {}\nexport const container = defineBuilderConfig({ injections: [{ token: ${name} }] });\n`;

it('a tsconfig that only names others gives the containers of the others', () => {
  const root = temp('neo-refs-');
  sides(root, ['./tsconfig.app.json', './server']);
  write(path.join(root, 'tsconfig.app.json'), JSON.stringify({ ...CASE_TWO, include: ['app'] }));
  write(path.join(root, 'server/tsconfig.json'), JSON.stringify({ ...CASE_TWO, include: ['.'] }));
  write(path.join(root, 'app/container.ts'), container('Page'));
  write(path.join(root, 'server/container.ts'), container('Route'));
  const results = analyseProjects([path.join(root, 'tsconfig.json')], root);
  expect(results.map((result) => [result.projectName, 'containers' in result ? result.containers.flatMap((shown) => shown.registrations.map(({ name }) => name)) : result.error])).toEqual([
    ['tsconfig.app.json', ['Page']],
    ['server', ['Route']],
  ]);
});

it('a project found twice is analysed once, and references in a circle end', () => {
  const root = temp('neo-refs-twice-');
  sides(root, ['./a', './a', './b']);
  sides(path.join(root, 'b'), ['..', '../a']);
  write(path.join(root, 'a/tsconfig.json'), JSON.stringify({ ...CASE_TWO, include: ['.'] }));
  write(path.join(root, 'a/container.ts'), container('Once'));
  const results = analyseProjects(discoverTsconfigs(root), root);
  expect(results.map((result) => result.projectName)).toEqual(['a']);
});

it('a tsconfig with files of its own is the project, whatever it references', () => {
  const root = temp('neo-refs-own-');
  write(path.join(root, 'tsconfig.json'), JSON.stringify({ ...CASE_TWO, references: [{ path: './lib' }] }));
  write(path.join(root, 'lib/tsconfig.json'), JSON.stringify({ ...CASE_TWO, include: ['.'] }));
  write(path.join(root, 'src/container.ts'), container('Own'));
  write(path.join(root, 'lib/container.ts'), container('Lib'));
  expect(analyseProjects([path.join(root, 'tsconfig.json')], root).map((result) => 'fileNames' in result && result.fileNames.map((file) => path.basename(path.dirname(file))))).toEqual([['src']]);
});

it('a reference to a file that is not there says so once, with its name', () => {
  const root = temp('neo-refs-lost-');
  sides(root, ['./.nuxt/tsconfig.app.json', './.nuxt/tsconfig.server.json']);
  expect(analyseProjects([path.join(root, 'tsconfig.json')], root)).toMatchObject([{
    tsconfig: path.join(root, 'tsconfig.json'),
    error: 'It references .nuxt/tsconfig.app.json, .nuxt/tsconfig.server.json: not found. A framework writes these files itself (Nuxt: `nuxt prepare`).',
  }]);
});
