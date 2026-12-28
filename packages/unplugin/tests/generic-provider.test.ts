import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { answerOf, checkOf, monorepo, workspace } from './helpers/check-and-run';
import { repoRoot } from './helpers/session-harness';

// #589: a generic class for a generic interface. Acceptance line -> test: A3, A4, A9, A10. Real check, real builds, and they are run.

const SLOW = 120_000;

/** Read before a bundle leaves the process in the project it built. */
const REPO = repoRoot();
const fromHere = createRequire(import.meta.url);
const TSPC = fromHere.resolve('ts-patch/bin/tspc.js');

const HEADER = `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
interface User { id: string; name: string }
interface Order { id: string; total: number }
interface Repo<T> { add(item: T): void; find(id: string): T | undefined }
`;

const MEMORY = `class MemoryRepo<T extends { id: string }> implements Repo<T> {
  private readonly items = new Map<string, T>();
  add(item: T): void { this.items.set(item.id, item); }
  find(id: string): T | undefined { return this.items.get(id); }
}
`;

const scratch: string[] = [];

afterEach(async () => {
  await workspace.release();
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** What the check reports and what the bundle answers for one `src/main.ts`. */
async function read(main: string): Promise<{ check: string[]; answer: unknown }> {
  const app = monorepo({ 'src/main.ts': main }, {});
  return { check: checkOf(app), answer: await answerOf(app, 'esbuild') };
}

/** Two forms of `Repo` with one class: what each holds, and that they are two instances. `more` is written beside `injections`. */
const twoForms = (more = ''): string => `${HEADER}${MEMORY}const container = defineBuilderConfig({ injections: [
  { token: useInterface<Repo<User>>(), provider: MemoryRepo },
  { token: useInterface<Repo<Order>>(), provider: MemoryRepo },
]${more} });
const users = container.resolve(useInterface<Repo<User>>());
const orders = container.resolve(useInterface<Repo<Order>>());
users.add({ id: 'u', name: 'ada' });
export const answer = [
  users.find('u')?.name,
  orders.find('u') === undefined,
  users instanceof MemoryRepo && orders instanceof MemoryRepo,
  Object.is(users, orders),
  users === container.resolve(useInterface<Repo<User>>()),
];
`;

const TWO_INSTANCES = ['ada', true, true, false, true];

/** A project for the patched `tsc` with the transformer of this package, and what `main.js` prints once it is emitted. */
function typedRun(main: string): { status: number | null; output: string; printed: string } {
  const dir = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'generic-provider-tsc-')));
  scratch.push(dir);
  mkdirSync(path.join(dir, 'src'));
  mkdirSync(path.join(dir, 'node_modules/@djodjonx'), { recursive: true });
  symlinkSync(path.join(REPO, 'packages/neosyringe'), path.join(dir, 'node_modules/@djodjonx/neosyringe'), 'junction');
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'app', type: 'module' }));
  writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify({
    compilerOptions: {
      target: 'ES2022', module: 'NodeNext', moduleResolution: 'NodeNext', lib: ['ES2022', 'DOM'], types: [], strict: true, skipLibCheck: true,
      rootDir: 'src', outDir: 'dist',
      plugins: [{ transform: path.join(REPO, 'packages/unplugin/dist/transformer.cjs'), transformProgram: true }],
    },
    include: ['src'],
  }));
  writeFileSync(path.join(dir, 'src/main.ts'), main);
  const run = (...args: string[]): { status: number | null; text: string } => {
    const ran = spawnSync(process.execPath, args, { cwd: dir, encoding: 'utf8' });
    return { status: ran.status, text: ran.stdout + ran.stderr };
  };
  const compiled = run(TSPC, '-p', '.', '--pretty', 'false');
  return { status: compiled.status, output: compiled.text, printed: compiled.status === 0 ? run('dist/main.js').text : 'not run' };
}

describe('a generic class for a generic interface in a build', { timeout: SLOW }, () => {
  it('two instances in both profiles', async () => {
    const full = await read(twoForms(", runtime: { profile: 'full' }"));
    const minimal = await read(twoForms(", runtime: { profile: 'minimal' }"));

    const built = { check: [], answer: TWO_INSTANCES };
    expect({ full, minimal }).toEqual({ full: built, minimal: built });
  });

  it('typed tsc output runs', () => {
    const main = `${twoForms()}declare const console: { log(text: string): void };
console.log(JSON.stringify(answer));
`;

    expect(typedRun(main)).toEqual({ status: 0, output: '', printed: `${JSON.stringify(TWO_INSTANCES)}\n` });
  });

  it('two parameters and inheritance run', async () => {
    const main = `${HEADER}interface Store<K, V> { put(key: K, value: V): void; get(key: K): V | undefined }
class MapStore<K, V> implements Store<K, V> {
  private readonly items = new Map<K, V>();
  put(key: K, value: V): void { this.items.set(key, value); }
  get(key: K): V | undefined { return this.items.get(key); }
}
class Base<T extends { id: string }> implements Repo<T> {
  protected readonly items: T[] = [];
  add(item: T): void { this.items.push(item); }
  find(id: string): T | undefined { return this.items.find((item) => item.id === id); }
}
class Heir<T extends { id: string }> extends Base<T> {}
const container = defineBuilderConfig({ injections: [
  { token: useInterface<Store<string, User>>(), provider: MapStore },
  { token: useInterface<Store<number, Order>>(), provider: MapStore },
  { token: useInterface<Repo<User>>(), provider: Heir },
] });
const byName = container.resolve(useInterface<Store<string, User>>());
const byNumber = container.resolve(useInterface<Store<number, Order>>());
const users = container.resolve(useInterface<Repo<User>>());
byName.put('a', { id: 'u', name: 'ada' });
users.add({ id: 'u', name: 'grace' });
export const answer = [byName.get('a')?.name, byNumber.get(1) === undefined, Object.is(byName, byNumber), users.find('u')?.name, users instanceof Heir];
`;

    expect(await read(main)).toEqual({ check: [], answer: ['ada', true, false, 'grace', true] });
  });

  it('dependency, plain interface and multi run', async () => {
    const main = `${HEADER}${MEMORY}interface Journal { lines: string[] }
class MemoryJournal implements Journal { lines: string[] = [] }
class Logged<T extends { id: string }> implements Repo<T> {
  constructor(private readonly journal: Journal) {}
  add(item: T): void { this.journal.lines.push(item.id); }
  find(_id: string): T | undefined { return undefined; }
}
interface Ping { ping(): string }
class Pinger<T = string> implements Ping {
  last?: T;
  ping(): string { return 'pong'; }
}
const container = defineBuilderConfig({ injections: [
  { token: useInterface<Journal>(), provider: MemoryJournal },
  { token: useInterface<Repo<User>>(), provider: Logged },
  { token: useInterface<Ping>(), provider: Pinger },
  { token: useInterface<Repo<Order>>(), provider: MemoryRepo, multi: true },
  { token: useInterface<Repo<Order>>(), provider: Logged, multi: true },
] });
container.resolve(useInterface<Repo<User>>()).add({ id: 'u', name: 'ada' });
const orders = container.resolveAll(useInterface<Repo<Order>>());
export const answer = [
  container.resolve(useInterface<Journal>()).lines,
  container.resolve(useInterface<Ping>()).ping(),
  orders.map((repo) => repo.constructor.name),
];
`;
    const mute = `${HEADER}interface Ping { ping(): string }
class Mute<T = string> { last?: T }
export const container = defineBuilderConfig({ injections: [{ token: useInterface<Ping>(), provider: Mute }] });
`;

    const refused = checkOf(monorepo({ 'src/main.ts': mute }, {}));

    expect({ run: await read(main), refused }).toEqual({
      run: { check: [], answer: [['u'], 'pong', ['MemoryRepo', 'Logged']] },
      refused: [expect.stringContaining("Type mismatch: Provider 'Mute<T>' is not assignable to token type 'Ping'. Missing member: 'ping'.")],
    });
  });
});
