import { writeFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CompilerSession } from '@djodjonx/neosyringe-core/context';
import { liveSession } from '../src/session';
import { NEO, Workspace, captured, outcome, type Hooks } from './helpers/session-harness';

// Acceptance line -> test (`describe::test`), the compiler process really killed (SIGKILL):
// A5 a dead session is replaced with its texts
// A6 a newer text wins over a dead overlay
// A7 a watch event reaches a dead overlay
// A8 a dead session is closed and counted out once
// A5 a build that transforms no marker file replaces a dead session at its end
// A7 a replacement leaves out a root deleted since the first build
// A5 a replacement takes a root created since the first build
// A5 a transform replaces a dead session though a listed root was deleted with no watch event
// A5 the end of a build replaces a dead session though a listed root was deleted with no watch event
//
// The workspace compiler is 5.9: the plugin is given the real 7.1 binding of core over its `typescript-native` package.

/** Each compiler process the plugin started, and how often its client was closed. */
const clients = vi.hoisted((): { pid: number; closes: number }[] => []);
/** The parts of the client the next processes start without. */
const altered = vi.hoisted(() => ({ withoutOnce: false }));

vi.mock('@djodjonx/neosyringe-core/context', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@djodjonx/neosyringe-core/context')>();
  const { createRequire: requireFrom } = await import('node:module');
  const { fileURLToPath } = await import('node:url');
  const load = requireFrom(fileURLToPath(new URL('../../core/package.json', import.meta.url)));
  const sync = load('typescript-native/sync') as { API: new (options: object) => { close(): void } };
  class Watched extends sync.API {
    constructor(options: object) {
      super(options);
      const client = { pid: (Reflect.get(this, 'client') as { channel: { child: { pid: number } } }).channel.child.pid, closes: 0 };
      clients.push(client);
      // `close` is a getter that keeps itself on the instance at its first read: the count wraps what it kept.
      const close = this.close;
      Object.defineProperty(this, 'close', {
        configurable: true,
        value: () => {
          client.closes += 1;
          close.call(this);
        },
      });
      if (altered.withoutOnce) Reflect.set((Reflect.get(this, 'client') as { channel: { child: object } }).channel.child, 'once', undefined);
    }
  }
  const compiler = {
    version: '7.1.2',
    sync: { ...sync, API: Watched },
    ast: load('typescript-native/ast'),
    is: load('typescript-native/ast/is'),
    fs: load('typescript-native/fs'),
  };
  const picked = actual.selectBinding({ version: '7.1.2', native: () => compiler as never });
  return { ...actual, selectBinding: () => picked };
});

const workspace = new Workspace();
afterEach(async () => {
  await workspace.release();
  clients.length = 0;
  altered.withoutOnce = false;
});

const SLOW = 60_000;
const container = (name: string, from: string): string =>
  `${NEO}\nimport { ${name} } from './${from}';\nexport const c = defineBuilderConfig({ injections: [{ token: ${name} }] });\n`;
const plain = (name: string, mark: string): string => `export class ${name} {}\nexport const mark = '${mark}';\n`;

/** `src/a.ts` imports `src/b.ts` and `src/c.ts`, which hold no marker. `extra/d.ts` holds one and the tsconfig does not list it. */
function project() {
  const dir = workspace.tempDir('session-recovery-');
  workspace.chdir(dir);
  // The 7.1 compiler has no `baseUrl`.
  const tsconfig = workspace.writeTsconfig(dir, { baseUrl: undefined }, { include: ['src'] });
  workspace.writeFiles(dir, {
    'src/a.ts': `${container('B', 'b')}import { C } from './c';\nexport const used = C;\n`,
    'src/b.ts': plain('B', 'b0'),
    'src/c.ts': plain('C', 'c0'),
    'extra/d.ts': `${NEO}\nexport class D {}\nexport const d = defineBuilderConfig({ injections: [{ token: D }] });\n`,
  });
  const hooks = workspace.vite(tsconfig);
  hooks.buildStart(true);
  const file = (name: string): string => path.join(dir, name).replace(/\\/g, '/');
  return { dir, hooks, file };
}

function sessionOf(hooks: Hooks): CompilerSession {
  const session = liveSession(hooks.state);
  if (!session) throw new Error('no open session');
  return session;
}

const pidOf = (session: CompilerSession): number => Reflect.get(session, 'pid') as number;

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function kill(pid: number): Promise<void> {
  process.kill(pid, 'SIGKILL');
  await vi.waitFor(() => expect(alive(pid), 'the killed compiler process is gone').toBe(false), { timeout: 10_000, interval: 10 });
}

/** The next build of a watch, whose transform of `a.ts` is the one that sees the dead process. */
function failedBuild(hooks: Hooks, entry: string): void {
  hooks.buildStart(true);
  expect(outcome(() => hooks.transform(entry)), 'the build that sees the death').toMatch(/^error: The compiler process failed in /);
}

const succeeds = (hooks: Hooks, entry: string): void => {
  expect(outcome(() => hooks.transform(entry)), 'the build after the death').not.toMatch(/^error:/);
};

/** The overlays and extra roots a session gives, by file name. */
function carried(session: CompilerSession) {
  const { overlays, roots } = session.carry();
  return { overlays: Object.fromEntries(overlays), roots };
}

/** The text the program of a session holds for a file. */
function readBy(session: CompilerSession, file: string): string {
  const view = session.view();
  const source = view.sourceFile(file);
  if (!source) throw new Error(`${file} is not in the program`);
  return view.syntax.fullTextOf(source);
}

describe('a plugin session whose compiler process died', () => {
  it('a dead session is replaced with its texts', { timeout: SLOW }, async () => {
    const { hooks, file } = project();
    succeeds(hooks, file('src/a.ts'));
    hooks.transform(file('src/b.ts'), plain('B', 'overlay'));
    hooks.transform(file('extra/d.ts'));
    const dead = sessionOf(hooks);
    const pid = pidOf(dead);
    await kill(pid);

    failedBuild(hooks, file('src/a.ts'));
    expect(dead.closed, 'the session of the dead process reads closed').toBe(true);
    const texts = { overlays: { [file('src/b.ts')]: plain('B', 'overlay') }, roots: [file('extra/d.ts')] };
    expect(carried(dead), 'and still gives its texts').toEqual(texts);

    succeeds(hooks, file('src/a.ts'));
    const next = sessionOf(hooks);
    expect(pidOf(next), 'a new process').not.toBe(pid);
    expect(carried(next)).toEqual(texts);
    expect(readBy(next, file('src/b.ts'))).toBe(plain('B', 'overlay'));
    expect(() => dead.carry(), 'the replaced session is closed').toThrow(/closed/);
  });

  it('a newer text wins over a dead overlay', { timeout: SLOW }, async () => {
    const { hooks, file } = project();
    succeeds(hooks, file('src/a.ts'));
    hooks.transform(file('src/b.ts'), plain('B', 'b-old'));
    hooks.transform(file('src/c.ts'), plain('C', 'c-old'));
    const pid = pidOf(sessionOf(hooks));
    await kill(pid);

    failedBuild(hooks, file('src/a.ts'));
    // The bundler gives `b.ts` as the disk has it, and `c.ts` with another text: no session is open to take them.
    hooks.transform(file('src/b.ts'), plain('B', 'b0'));
    hooks.transform(file('src/c.ts'), plain('C', 'c-new'));

    succeeds(hooks, file('src/a.ts'));
    const next = sessionOf(hooks);
    expect(pidOf(next)).not.toBe(pid);
    expect({ b: readBy(next, file('src/b.ts')), c: readBy(next, file('src/c.ts')) }).toEqual({
      b: plain('B', 'b0'),
      c: plain('C', 'c-new'),
    });
  });

  it('a watch event reaches a dead overlay', { timeout: SLOW }, async () => {
    const { hooks, file } = project();
    succeeds(hooks, file('src/a.ts'));
    hooks.transform(file('src/b.ts'), plain('B', 'b-old'));
    hooks.transform(file('extra/d.ts'), `${NEO}\nexport class D {}\nexport const d = defineBuilderConfig({ injections: [{ token: D }] });\n// old\n`);
    const dead = sessionOf(hooks);
    await kill(pidOf(dead));
    failedBuild(hooks, file('src/a.ts'));

    writeFileSync(file('src/b.ts'), plain('B', 'b-disk'));
    hooks.watchChange(file('src/b.ts'), 'update');
    rmSync(file('extra/d.ts'));
    hooks.watchChange(file('extra/d.ts'), 'delete');
    expect(carried(dead), 'before any transform').toEqual({ overlays: {}, roots: [] });

    succeeds(hooks, file('src/a.ts'));
    const next = sessionOf(hooks);
    expect(carried(next)).toEqual({ overlays: {}, roots: [] });
    expect(readBy(next, file('src/b.ts'))).toBe(plain('B', 'b-disk'));
  });

  it('a build that transforms no marker file replaces a dead session at its end', { timeout: SLOW }, async () => {
    const { hooks, file } = project();
    // On the disk `C` is a class the container does not hold. The text the bundler gives makes it another name of `B`.
    const aliased = 'export class B {}\nexport { B as C };\n';
    workspace.writeFiles(path.dirname(file('src/b.ts')), {
      'b.ts': 'export class B {}\nexport class C {}\n',
      'main.ts': "import { c } from './a';\nimport { C } from './b';\nexport const resolved = c.resolve(C);\n",
      'x.ts': plain('X', 'x0'),
    });
    hooks.transform(file('src/b.ts'), aliased);
    for (const name of ['src/a.ts', 'src/main.ts', 'src/x.ts']) succeeds(hooks, file(name));
    let edits = 0;
    /** A rebuild of a watch after an edit of `x.ts` alone: the bundler keeps the other transforms. */
    const rebuild = (): string => {
      hooks.buildStart(true);
      edits += 1;
      hooks.transform(file('src/x.ts'), plain('X', `x${edits}`));
      return captured(() => hooks.buildEnd());
    };
    expect(rebuild(), 'before the death').toBe('');
    const dead = sessionOf(hooks);
    const pid = pidOf(dead);
    const started = clients.length;
    await kill(pid);

    expect(rebuild(), 'the build that sees the death').toMatch(/^The compiler process failed in /);
    expect([rebuild(), rebuild()], 'the builds after it').toEqual(['', '']);
    const next = sessionOf(hooks);
    expect(pidOf(next), 'a new process').not.toBe(pid);
    expect(clients.length - started, 'one new process for both builds').toBe(1);
    expect(carried(next).overlays[file('src/b.ts')]).toBe(aliased);
    expect(hooks.state.openSessions).toBe(1);
    expect(() => dead.carry(), 'the replaced session is closed').toThrow(/closed/);
  });

  it('a replacement leaves out a root deleted since the first build', { timeout: SLOW }, async () => {
    const { hooks, file } = project();
    // A root the tsconfig lists and nothing imports.
    workspace.writeFiles(path.dirname(file('src/a.ts')), { 'e.ts': plain('E', 'e0') });
    succeeds(hooks, file('src/a.ts'));
    await kill(pidOf(sessionOf(hooks)));
    failedBuild(hooks, file('src/a.ts'));

    rmSync(file('src/e.ts'));
    hooks.watchChange(file('src/e.ts'), 'delete');
    succeeds(hooks, file('src/a.ts'));
  });

  it('a replacement takes a root created since the first build', { timeout: SLOW }, async () => {
    const { hooks, file } = project();
    succeeds(hooks, file('src/a.ts'));
    await kill(pidOf(sessionOf(hooks)));
    failedBuild(hooks, file('src/a.ts'));

    writeFileSync(file('src/f.ts'), plain('F', 'f0'));
    hooks.watchChange(file('src/f.ts'), 'create');
    succeeds(hooks, file('src/a.ts'));
    expect(sessionOf(hooks).has(file('src/f.ts')), 'the tsconfig lists it now').toBe(true);
  });

  it('a transform replaces a dead session though a listed root was deleted with no watch event', { timeout: SLOW }, async () => {
    const { hooks, file } = project();
    // A root the tsconfig lists and nothing imports: no watcher follows it.
    workspace.writeFiles(path.dirname(file('src/a.ts')), { 'e.ts': plain('E', 'e0') });
    succeeds(hooks, file('src/a.ts'));
    const pid = pidOf(sessionOf(hooks));
    rmSync(file('src/e.ts'));
    await kill(pid);
    failedBuild(hooks, file('src/a.ts'));

    hooks.buildStart(true);
    succeeds(hooks, file('src/a.ts'));
    expect(pidOf(sessionOf(hooks)), 'a new process').not.toBe(pid);
  });

  it('the end of a build replaces a dead session though a listed root was deleted with no watch event', { timeout: SLOW }, async () => {
    const { hooks, file } = project();
    workspace.writeFiles(path.dirname(file('src/a.ts')), {
      'e.ts': plain('E', 'e0'),
      'main.ts': "import { c } from './a';\nimport { B } from './b';\nexport const resolved = c.resolve(B);\n",
      'x.ts': plain('X', 'x0'),
    });
    for (const name of ['src/a.ts', 'src/main.ts', 'src/x.ts']) succeeds(hooks, file(name));
    let edits = 0;
    /** A rebuild of a watch after an edit of `x.ts` alone, which holds no marker. */
    const rebuild = (): string => {
      hooks.buildStart(true);
      edits += 1;
      hooks.transform(file('src/x.ts'), plain('X', `x${edits}`));
      return captured(() => hooks.buildEnd());
    };
    expect(rebuild(), 'before the death').toBe('');
    const pid = pidOf(sessionOf(hooks));
    rmSync(file('src/e.ts'));
    await kill(pid);

    expect(rebuild(), 'the build that sees the death').toMatch(/^The compiler process failed in /);
    expect(rebuild(), 'the build after it').toBe('');
    expect(pidOf(sessionOf(hooks)), 'a new process').not.toBe(pid);
  });

  it('a dead session is closed and counted out once', { timeout: SLOW }, async () => {
    const { hooks, file } = project();
    const closesOf = (pid: number): number | undefined => clients.find((client) => client.pid === pid)?.closes;
    succeeds(hooks, file('src/a.ts'));
    const replaced = sessionOf(hooks);
    const first = pidOf(replaced);
    await kill(first);
    failedBuild(hooks, file('src/a.ts'));

    succeeds(hooks, file('src/a.ts'));
    expect({ open: hooks.state.openSessions, closes: closesOf(first) }, 'replaced').toEqual({ open: 1, closes: 1 });
    expect(() => replaced.carry()).toThrow(/closed/);

    const last = sessionOf(hooks);
    const second = pidOf(last);
    await kill(second);
    failedBuild(hooks, file('src/a.ts'));
    hooks.closeWatcher();
    hooks.closeWatcher();
    expect({ open: hooks.state.openSessions, closes: closesOf(second) }, 'closed with the instance').toEqual({ open: 0, closes: 1 });
    expect(() => last.carry()).toThrow(/closed/);
  });

  it('without child.once', { timeout: SLOW }, () => {
    altered.withoutOnce = true;
    const { hooks, file } = project();
    expect(outcome(() => hooks.transform(file('src/a.ts'))), 'the build stops with the refusal').toMatch(
      /^error: NEO_TYPESCRIPT_UNSUPPORTED: .*`child\.once`/,
    );
  });
});
