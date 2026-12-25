import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

// A build refused by NeoSyringe writes nothing. An incremental compiler remembers which files it still owes: the build
// after the fix has to write the files changed during the refused one, as it does after an ordinary type error.

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(here, '../package.json'));
const tspc = require.resolve('ts-patch/bin/tspc.js');
const transformer = path.resolve(here, '../dist/transformer.cjs');
const syringeTypes = path.resolve(here, '../../neosyringe/dist/index.d.mts');

const CLOCK = 'export class Clock { now(): number { return 1; } }\n';
const GREETER = 'export class Greeter { hello(): string { return "before"; } }\n';
const GREETER_WITH_CLOCK = `import { Clock } from './clock';
export class Greeter { constructor(readonly clock: Clock) {} hello(): string { return "after"; } }
`;
const container = (...tokens: string[]): string => `import { defineBuilderConfig } from '@djodjonx/neosyringe';
import { Clock } from './clock';
import { Greeter } from './greeter';
export const clocks = [Clock];
export const container = defineBuilderConfig({ name: 'App', injections: [${tokens.map((token) => `{ token: ${token} }`).join(', ')}] });
`;
const TYPE_ERROR = 'export const count: number = "one";\n';

const MINUTE = 60_000;
const dirs: string[] = [];
const children: ChildProcess[] = [];

afterEach(async () => {
  for (const child of children.splice(0)) {
    const ended = new Promise((resolve) => child.once('exit', resolve));
    if (child.exitCode === null && child.kill()) await ended;
  }
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

/** A project whose files build: `Greeter` needs nothing yet. */
function project(compilerOptions: Record<string, unknown>): string {
  const dir = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'tsc-red-build-')));
  dirs.push(dir);
  mkdirSync(path.join(dir, 'src'));
  write(dir, 'clock.ts', CLOCK);
  write(dir, 'greeter.ts', GREETER);
  write(dir, 'container.ts', container('Greeter'));
  writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify({
    compilerOptions: {
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'bundler',
      strict: true,
      types: [],
      skipLibCheck: true,
      rootDir: 'src',
      outDir: 'out',
      paths: { '@djodjonx/neosyringe': [syringeTypes] },
      plugins: [{ transform: transformer, transformProgram: true }],
      ...compilerOptions,
    },
    include: ['src'],
  }));
  return dir;
}

function write(dir: string, name: string, text: string): void {
  writeFileSync(path.join(dir, 'src', name), text);
}

const out = (dir: string, name: string): string => path.join(dir, 'out', name);
const emitted = (dir: string, name: string): string => (existsSync(out(dir, name)) ? readFileSync(out(dir, name), 'utf8') : 'not written');

/** One run of the patched tsc: its exit code, the codes of its errors and the names of the files it wrote. */
function tsc(dir: string, ...args: string[]): { status: number | null; codes: string[]; wrote: string[]; stdout: string } {
  const ran = spawnSync(process.execPath, [tspc, ...(args.length > 0 ? args : ['-p', '.']), '--pretty', 'false', '--listEmittedFiles'], { cwd: dir, encoding: 'utf8' });
  const wrote = [...ran.stdout.matchAll(/^TSFILE: (.+)$/gm)].map((match) => path.basename(match[1]?.trim() ?? ''));
  return { status: ran.status, codes: [...ran.stdout.matchAll(/error (TS\d+)/g)].map((match) => match[1] ?? ''), wrote: wrote.toSorted(), stdout: ran.stdout };
}

/** Refused build: `Greeter` takes a `Clock` nobody registers. Then the fix, in the container only. */
function breakThenFix(dir: string, ...args: string[]): { red: ReturnType<typeof tsc>; whileRed: string; fixed: ReturnType<typeof tsc> } {
  write(dir, 'greeter.ts', GREETER_WITH_CLOCK);
  const red = tsc(dir, ...args);
  const whileRed = emitted(dir, 'greeter.js');
  write(dir, 'container.ts', container('Greeter', 'Clock'));
  return { red, whileRed, fixed: tsc(dir, ...args) };
}

describe('tsc after a build NeoSyringe refused', () => {
  it.each([{ incremental: true }, { incremental: true, noEmitOnError: true }, { incremental: true, noEmitOnError: false }, { composite: true }])(
    'the build after the fix writes the file changed during the refused build: %o', { timeout: MINUTE }, (options) => {
      const dir = project(options);
      expect(tsc(dir).status).toBe(0);
      const { red, whileRed, fixed } = breakThenFix(dir);
      expect(red.status).toBe(1);
      expect(red.codes).toEqual(['TS9995']);
      expect(whileRed).toContain('before');
      expect(fixed.codes).toEqual([]);
      expect(emitted(dir, 'greeter.js')).toContain('after');
    });

  it('the first build is refused: the next one writes every file', { timeout: MINUTE }, () => {
    const dir = project({ incremental: true });
    const { red, whileRed, fixed } = breakThenFix(dir);
    expect(red.status).toBe(1);
    expect(whileRed).toBe('not written');
    expect(fixed.status).toBe(0);
    expect(fixed.wrote.filter((name) => name.endsWith('.js'))).toEqual(['clock.js', 'container.js', 'greeter.js']);
  });

  it('tsc -b writes the script and the declaration changed during the refused build', { timeout: MINUTE }, () => {
    const dir = project({ composite: true });
    expect(tsc(dir, '-b').status).toBe(0);
    const { red, fixed } = breakThenFix(dir, '-b');
    expect(red.codes).toEqual(['TS9995']);
    expect(fixed.status).toBe(0);
    expect(emitted(dir, 'greeter.js')).toContain('after');
    expect(emitted(dir, 'greeter.d.ts')).toContain('clock: Clock');
  });

  it('a refused build run twice reports the error twice', { timeout: MINUTE }, () => {
    const dir = project({ incremental: true });
    write(dir, 'greeter.ts', GREETER_WITH_CLOCK);
    expect([tsc(dir).codes, tsc(dir).codes]).toEqual([['TS9995'], ['TS9995']]);
  });

  it('a refused build also reports the type errors of the project', { timeout: MINUTE }, () => {
    const dir = project({ incremental: true });
    write(dir, 'greeter.ts', GREETER_WITH_CLOCK);
    write(dir, 'typo.ts', TYPE_ERROR);
    const ran = tsc(dir);
    expect(ran.codes.toSorted()).toEqual(['TS2322', 'TS9995']);
    expect(ran.wrote.filter((name) => name.endsWith('.js'))).toEqual([]);
  });

  it('a project with no error keeps its own options and writes nothing on the second build', { timeout: MINUTE }, () => {
    const dir = project({ incremental: true });
    expect(tsc(dir).status).toBe(0);
    const buildInfo = readFileSync(path.join(dir, 'tsconfig.tsbuildinfo'), 'utf8');
    expect(buildInfo).toContain('"strict":true');
    expect(buildInfo).not.toContain('noEmitOnError');
    expect(tsc(dir)).toMatchObject({ status: 0, wrote: [] });
  });

  it('tsc --watch writes the file changed during the refused build', { timeout: 2 * MINUTE }, async () => {
    const dir = project({});
    const watch = spawn(process.execPath, [tspc, '-p', '.', '--watch', '--preserveWatchOutput', '--pretty', 'false'], { cwd: dir });
    children.push(watch);
    let log = '';
    watch.stdout.on('data', (chunk: Buffer) => { log += chunk.toString(); });
    const builds = (): string[] => [...log.matchAll(/Found (\d+) error/g)].map((match) => match[1] ?? '');
    const build = (count: number): Promise<string[]> => expect.poll(builds, { timeout: MINUTE / 2 }).toHaveLength(count).then(builds);
    await build(1);
    write(dir, 'greeter.ts', GREETER_WITH_CLOCK);
    await build(2);
    write(dir, 'container.ts', container('Greeter', 'Clock'));
    expect(await build(3), log).toEqual(['0', '1', '0']);
    expect(emitted(dir, 'greeter.js')).toContain('after');
  });
});

describe('the tsc page', () => {
  // Plugin 0.9.0 and older told the compiler that the files of a refused build were written: only a deleted build info repairs that.
  it('the tsc page says to delete an old build info file once', () => {
    const page = readFileSync(path.resolve(here, '../../../docs/guide/setup/tsc.md'), 'utf8');
    expect(page).toContain('delete the `.tsbuildinfo` once');
  });
});
