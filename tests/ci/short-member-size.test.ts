import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * Issue #292, the size of the audit graph and the budget. The graph is 1000 plain classes in 5 layers of 200: each class of a
 * layer takes 3 classes of the layer below, one root takes the top layer. It is built by the real esbuild plugin with `debug`
 * off, then minified by esbuild. Needs a fresh `pnpm build` (packages/unplugin/dist).
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const pluginRequire = createRequire(path.join(root, 'packages/unplugin/package.json'));

/** Minified bytes of the audit graph on the base commit 043366e (readable names), measured by this test. */
const BASE_MINIFIED_BYTES = 368093;
/** The share of the base size the short names must reach: at most 80%. */
const BUDGET_SHARE = 0.8;

/** A per-service member of the base: its name holds the class name (a class member is never shortened by the minifier). */
const READABLE_MEMBER = /\b(_get_|_direct_|create_)L\dC\d+/;

const LAYERS = 5;
const WIDTH = 200;
const CLASSES = LAYERS * WIDTH;

function classOf(layer: number, index: number): string {
  return `L${layer}C${index}`;
}

function auditSource(): string {
  const lines = ["import { defineBuilderConfig } from '@djodjonx/neosyringe';", ''];
  for (let layer = 0; layer < LAYERS; layer += 1) {
    for (let index = 0; index < WIDTH; index += 1) {
      const name = classOf(layer, index);
      if (layer === 0) {
        lines.push(`export class ${name} { readonly id = '${name}'; }`);
        continue;
      }
      const below = [0, 1, 2].map((step) => classOf(layer - 1, (index + step) % WIDTH));
      lines.push(`export class ${name} { readonly id = '${name}'; constructor(${below.map((dep, at) => `readonly d${at}: ${dep}`).join(', ')}) {} }`);
    }
  }
  const top = Array.from({ length: WIDTH }, (_, index) => classOf(LAYERS - 1, index));
  lines.push(`export class Root { constructor(${top.map((dep, at) => `readonly t${at}: ${dep}`).join(', ')}) {} }`);
  const everyone = [...Array.from({ length: CLASSES }, (_, at) => classOf(Math.floor(at / WIDTH), at % WIDTH)), 'Root'];
  lines.push('', 'export const container = defineBuilderConfig({', "  name: 'Audit',", `  injections: [${everyone.map((name) => `{ token: ${name} }`).join(', ')}],`, '});');
  lines.push('', 'export function run(): unknown[] {');
  lines.push('  const own = (token: unknown) => { const value = container.resolve(token as never) as { id?: string }; return value; };');
  lines.push(`  const first = own(${classOf(0, 0)});`);
  lines.push(`  const last = own(${classOf(LAYERS - 1, WIDTH - 1)});`);
  lines.push(`  const second = own(${classOf(0, 0)});`);
  lines.push('  const all = [');
  for (let layer = 0; layer < LAYERS; layer += 1) {
    for (let index = 0; index < WIDTH; index += 1) lines.push(`    own(${classOf(layer, index)}) instanceof ${classOf(layer, index)},`);
  }
  lines.push('  ];');
  lines.push('  const rootOk = own(Root) instanceof Root;');
  lines.push('  return [first instanceof ' + classOf(0, 0) + ', last instanceof ' + classOf(LAYERS - 1, WIDTH - 1) + ', second === first, rootOk, ...all];');
  lines.push('}');
  return lines.join('\n');
}

interface Bundles {
  readonly minified: string;
  readonly bytes: number;
}

async function bundleAudit(): Promise<Bundles> {
  const dir = mkdtempSync(path.join(tmpdir(), 'short-member-size-'));
  const previous = process.env.NODE_ENV;
  try {
    const syringe = path.join(root, 'packages/neosyringe').replace(/\\/g, '/');
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'app.ts'), auditSource());
    writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify({
      compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'bundler', strict: true, baseUrl: '.', paths: { '@djodjonx/neosyringe': [syringe] } },
      include: ['**/*.ts'],
    }));
    const plugin = pluginRequire('./dist/index.cjs') as {
      neoSyringePlugin: { esbuild: (options: { project: string; debug?: boolean }) => { name: string; setup: (build: object) => void } };
    };
    const esbuild = pluginRequire('esbuild') as {
      build: (options: object) => Promise<{ outputFiles: { text: string }[] }>;
    };
    process.env.NODE_ENV = 'production';
    const result = await esbuild.build({
      absWorkingDir: dir,
      entryPoints: ['app.ts'],
      bundle: true,
      write: false,
      minify: true,
      format: 'cjs',
      platform: 'node',
      define: { 'process.env.NODE_ENV': '"production"' },
      plugins: [plugin.neoSyringePlugin.esbuild({ project: path.join(dir, 'tsconfig.json'), debug: false })],
    });
    const minified = result.outputFiles[0]?.text ?? '';
    return { minified, bytes: Buffer.byteLength(minified) };
  } finally {
    if (previous === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous;
    rmSync(dir, { recursive: true, force: true });
  }
}

function execute(code: string): unknown[] {
  const record: { exports: { run?: () => unknown[] } } = { exports: {} };
  new Function('module', 'exports', 'require', code)(record, record.exports, (id: string) => {
    throw new Error(`unexpected require ${id}`);
  });
  if (typeof record.exports.run !== 'function') throw new Error('bundle did not export run');
  return record.exports.run();
}

describe('short member names, size and budget', () => {
  let bundle: Bundles;

  beforeAll(async () => {
    bundle = await bundleAudit();
  }, 600_000);

  afterAll(() => undefined);

  it('audit graph minified is at most 80% of the base size', () => {
    // Short names exist: the minified text keeps no member named after a token (a class member is never shortened by the minifier).
    process.stdout.write(`short-member-size minified=${bundle.bytes} base=${BASE_MINIFIED_BYTES}\n`);
    expect(READABLE_MEMBER.test(bundle.minified), 'a per-service member is named after its token').toBe(false);
    expect(BASE_MINIFIED_BYTES, 'the base size is recorded').toBeGreaterThan(0);
    expect(bundle.bytes).toBeLessThanOrEqual(Math.floor(BASE_MINIFIED_BYTES * BUDGET_SHARE));
  });

  it('audit graph resolves each class, first, last, second', () => {
    expect(READABLE_MEMBER.test(bundle.minified), 'a per-service member is named after its token').toBe(false);
    const answers = execute(bundle.minified);
    expect(answers).toHaveLength(4 + CLASSES);
    // first, last, second call (the second is the cached first), then every class its own instance, then the root.
    expect(answers.slice(0, 4)).toEqual([true, true, true, true]);
    expect(answers.every((answer) => answer === true)).toBe(true);
  }, 120_000);

  it('SIZE_BUDGET equals the record of the real check', () => {
    const cli = path.join(root, 'scripts/ci/size-budget.mjs');
    const run = spawnSync(process.execPath, [cli], { encoding: 'utf8', cwd: root, env: { ...process.env } });
    const rows = new Map<string, { measured: number; budget: number }>();
    for (const line of run.stdout.split('\n')) {
      const row = /^(full|minimal) measured=(\d+(?:\.\d+)?) budget=(\d+(?:\.\d+)?) diff=/.exec(line);
      if (row?.[1] !== undefined) rows.set(row[1], { measured: Number(row[2]), budget: Number(row[3]) });
    }
    expect([...rows.keys()].sort(), `check output: ${run.stdout}${run.stderr}`).toEqual(['full', 'minimal']);
    // The budget is the measure: the check prints no `record=` (nothing below the budget) and passes.
    for (const [profile, row] of rows) expect(row.budget, `${profile} budget is the measure`).toBe(row.measured);
    expect(run.status, run.stdout).toBe(0);
    // Lower than the budget of the base (the numbers of contributing/benchmarks/size-budget.md before this change).
    expect(rows.get('full')?.budget).toBeLessThan(419.5);
    expect(rows.get('minimal')?.budget).toBeLessThan(464.51);
  }, 600_000);
});
