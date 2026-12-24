import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

// examples/shop as its README tells it: the build and the run print what the page shows, and each change of the table
// "Break it" gives the error it names. A copy of the example is used, on the packages of this checkout: needs `pnpm build`.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const example = path.join(root, 'examples/shop');
const TIMEOUT = 60_000;

const copies: string[] = [];
afterEach(() => {
  for (const dir of copies.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

/** A copy of the example. Its `node_modules` link to the packages of the repository. */
function copyOfShop(): string {
  expect(existsSync(path.join(example, 'package.json')), 'examples/shop is not there').toBe(true);
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-shop-')));
  copies.push(dir);
  cpSync(example, dir, { recursive: true, filter: (source) => !['node_modules', 'dist'].includes(path.basename(source)) });
  const links = {
    '@djodjonx/neosyringe': 'packages/neosyringe',
    '@djodjonx/neosyringe-plugin': 'packages/unplugin',
    esbuild: 'packages/unplugin/node_modules/esbuild',
    typescript: 'packages/unplugin/node_modules/typescript',
  };
  for (const [name, target] of Object.entries(links)) {
    const link = path.join(dir, 'node_modules', name);
    mkdirSync(path.dirname(link), { recursive: true });
    symlinkSync(realpathSync(path.join(root, target)), link, 'junction');
  }
  return dir;
}

function node(dir: string, ...args: string[]): { status: number | null; stdout: string; all: string } {
  const ran = spawnSync(process.execPath, args, { cwd: dir, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: undefined } });
  return { status: ran.status, stdout: ran.stdout, all: `${ran.stdout}\n${ran.stderr}` };
}
const check = (dir: string) => node(dir, path.join(root, 'packages/cli/dist/index.mjs'));

function edit(dir: string, file: string, change: (text: string) => string): void {
  const target = path.join(dir, file);
  const before = readFileSync(target, 'utf8');
  const after = change(before);
  expect(after, `the change does nothing to ${file}`).not.toBe(before);
  writeFileSync(target, after);
}

const readme = (): string => {
  const file = path.join(example, 'README.md');
  return existsSync(file) ? readFileSync(file, 'utf8').replaceAll('\r\n', '\n') : '';
};

describe('examples/shop', () => {
  it('prints what its README shows', () => {
    const dir = copyOfShop();
    const types = node(dir, 'node_modules/typescript/bin/tsc', '--noEmit', '-p', '.');
    expect(types.status, types.all).toBe(0);
    const built = node(dir, 'build.mjs');
    expect(built.status, built.all).toBe(0);
    const ran = node(dir, 'dist/shop.mjs');
    const [, shown] = /prints:\n\n```text\n([\s\S]*?)```/.exec(readme()) ?? [];
    expect(ran.stdout, ran.all).toBe(shown);
  }, TIMEOUT);

  it('has the four containers and the 20 services its README counts, with no error', () => {
    const dir = copyOfShop();
    const checked = check(dir);
    expect(checked.status, checked.all).toBe(0);
    expect(checked.stdout).toContain('4 container(s)');
    const { all } = node(dir, path.join(root, 'packages/cli/dist/index.mjs'), '--json');
    expect(all).not.toContain('NEO_');
    const files = ['app', 'store/store', 'checkout/checkout', 'backoffice/backoffice'].map((name) => readFileSync(path.join(dir, `src/${name}.container.ts`), 'utf8'));
    // One service per token of a container: the two listeners are one service.
    const services = files.map((text) => new Set([...text.matchAll(/^\s+(?:\{ )?token: (\w+)/gm)].map(([, token]) => token)).size);
    expect(services).toEqual([5, 5, 7, 3]);
    expect(readme()).toContain(`four containers and ${services.reduce((sum, count) => sum + count, 0)} services`);
  }, TIMEOUT);

  it('without its TaxCalculator, the check stops on the service that needs it', () => {
    const dir = copyOfShop();
    expect(readme()).toContain('In `src/checkout/checkout.container.ts`, remove `{ token: TaxCalculator },` | [`NEO_MISSING_PROVIDER`]');
    edit(dir, 'src/checkout/checkout.container.ts', (text) => text.replace('{ token: TaxCalculator },', ''));
    const checked = check(dir);
    expect(checked.status).toBe(1);
    expect(checked.all).toMatch(/checkout\.container\.ts:\d+:\d+ error NEO_MISSING_PROVIDER\n.*'TaxCalculator' required by 'Checkout'/);
  }, TIMEOUT);

  it('with its Clock twice, the check stops on the second one', () => {
    const dir = copyOfShop();
    expect(readme()).toContain('In `src/app.container.ts`, write `{ token: Clock },` twice | [`NEO_DUPLICATE_PROVIDER`]');
    edit(dir, 'src/app.container.ts', (text) => text.replace('{ token: Clock },', '{ token: Clock },\n    { token: Clock },'));
    const checked = check(dir);
    expect(checked.status).toBe(1);
    expect(checked.all).toMatch(/app\.container\.ts:\d+:\d+ error NEO_DUPLICATE_PROVIDER\n.*Clock/);
  }, TIMEOUT);
});
