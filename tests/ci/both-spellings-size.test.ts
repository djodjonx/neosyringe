import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

/**
 * #574: every token of a container answers both spellings, and the container of 60 services stays within 2 % of its size before.
 * The classes are left out of the bundle: the bytes are those of the generated container. Needs a fresh `pnpm build`.
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const pluginRequire = createRequire(path.join(root, 'packages/unplugin/package.json'));

/** Minified bytes of the same program on the base commit 62f5f1a7, with no other spelling written, measured by this test. */
const BASE_MINIFIED_BYTES = 22035;

const DOMAINS = ['User', 'Order', 'Invoice', 'Payment', 'Catalog', 'Shipping', 'Audit', 'Session', 'Report', 'Search', 'Billing', 'Stock'];
const ROLES = ['Repository', 'Gateway', 'Validator', 'Service', 'Controller'];
const NAMES = ROLES.flatMap((role) => DOMAINS.map((domain) => `${domain}${role}`));

/** One service in five is registered by the interface it implements, one in ten is disposable. */
const byInterface = (index: number): boolean => index % 5 === 2;
const disposable = (index: number): boolean => index % 10 === 0;

/** A layer takes the two services of its domain, and of the next domain, in the layer below. */
function dependenciesOf(index: number): number[] {
  if (index < DOMAINS.length) return [];
  return [index - DOMAINS.length, index - DOMAINS.length + (index % DOMAINS.length === DOMAINS.length - 1 ? -1 : 1)];
}

function servicesSource(): string {
  return NAMES.map((name, index) => {
    const args = dependenciesOf(index).map((dep, at) => `readonly d${at}: ${byInterface(dep) ? 'I' : ''}${NAMES[dep]}`).join(', ');
    const contract = byInterface(index) ? ` implements I${name}` : '';
    const dispose = disposable(index) ? ' dispose(): void {}' : '';
    const declared = byInterface(index) ? `export interface I${name} { readonly id: string }\n` : '';
    return `${declared}export class ${name}${contract} { readonly id: string = '${name}'; constructor(${args}) {}${dispose} }`;
  }).join('\n');
}

function appSource(): string {
  const rows = NAMES.map((name, index) => (byInterface(index) ? `{ token: useInterface<I${name}>(), provider: ${name} }` : `{ token: ${name} }`));
  const contracts = NAMES.filter((_, index) => byInterface(index)).map((name) => `type I${name}`);
  return [
    "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';",
    `import { ${[...NAMES, ...contracts].join(', ')} } from './services';`,
    `export const container = defineBuilderConfig({ name: 'Shop', injections: [${rows.join(', ')}] });`,
    // A token no program file writes: the text of the interface spelling of a class token.
    'export function resolve(token: unknown): unknown { return container.resolve(token as never); }',
    `export const classes = { ${NAMES.join(', ')} };`,
  ].join('\n');
}

async function build(external: boolean): Promise<string> {
  const dir = mkdtempSync(path.join(tmpdir(), 'both-spellings-size-'));
  const previous = process.env.NODE_ENV;
  try {
    const syringe = path.join(root, 'packages/neosyringe').replace(/\\/g, '/');
    writeFileSync(path.join(dir, 'services.ts'), servicesSource());
    writeFileSync(path.join(dir, 'app.ts'), appSource());
    writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify({
      compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'bundler', strict: true, baseUrl: '.', paths: { '@djodjonx/neosyringe': [syringe] } },
      include: ['**/*.ts'],
    }));
    const plugin = pluginRequire('./dist/index.cjs') as {
      neoSyringePlugin: { esbuild: (options: { project: string; debug?: boolean }) => object };
    };
    const esbuild = pluginRequire('esbuild') as { build: (options: object) => Promise<{ outputFiles: { text: string }[] }> };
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
      external: external ? ['./services'] : [],
      plugins: [plugin.neoSyringePlugin.esbuild({ project: path.join(dir, 'tsconfig.json'), debug: false })],
    });
    return result.outputFiles[0]?.text ?? '';
  } finally {
    if (previous === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous;
    rmSync(dir, { recursive: true, force: true });
  }
}

interface App {
  resolve(token: unknown): unknown;
  classes: Record<string, new () => unknown>;
}

function execute(code: string): App {
  const module = { exports: {} as App };
  new Function('module', 'exports', 'require', code)(module, module.exports, createRequire(import.meta.url));
  return module.exports;
}

describe('both spellings, size of a container of 60 services', () => {
  let container = '';
  let program = '';

  beforeAll(async () => {
    container = await build(true);
    program = await build(false);
  }, 120_000);

  it('60 services', () => {
    const bytes = Buffer.byteLength(container);
    process.stdout.write(`both-spellings-size minified=${bytes} base=${BASE_MINIFIED_BYTES}\n`);
    expect(bytes).toBeLessThanOrEqual(Math.floor(BASE_MINIFIED_BYTES * 1.02));
    const app = execute(program);
    const [first] = NAMES;
    const id = /"(UserRepository_[0-9a-f]+)"/.exec(program)?.[1] ?? 'no interface key is written';
    expect(app.resolve(id)).toBe(app.resolve(app.classes[first]));
  });
});
