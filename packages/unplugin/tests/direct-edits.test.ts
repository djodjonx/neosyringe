import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TraceMap, originalPositionFor } from '@jridgewell/trace-mapping';
import { afterEach, describe, expect, it } from 'vitest';
import { transformModule } from '../src/hostHooks';
import { closeInstance, createHost } from '../src/hostState';
import type { MappedEdit } from '../src/text/edits';

/** The edits of the plan as the `register` entry writes them: the hosts `node` and `deno`. */

type Pass = (edits: readonly MappedEdit[], file: string, host: 'node' | 'deno') => MappedEdit[];

const neosyringe = fileURLToPath(new URL('../../neosyringe', import.meta.url));

const made: string[] = [];

afterEach(() => {
  for (const directory of made.splice(0)) rmSync(directory, { recursive: true, force: true });
});

function project(files: Readonly<Record<string, string>>): string {
  // The long name: on Windows the temporary folder is spelled `RUNNER~1`.
  const directory = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'direct-edits-')));
  made.push(directory);
  mkdirSync(path.join(directory, 'node_modules/@djodjonx'), { recursive: true });
  symlinkSync(neosyringe, path.join(directory, 'node_modules/@djodjonx/neosyringe'), 'junction');
  const all = {
    'package.json': '{ "type": "module" }\n',
    'tsconfig.json': '{ "compilerOptions": { "target": "ESNext", "module": "ESNext", "moduleResolution": "bundler", "allowImportingTsExtensions": true, "noEmit": true, "strict": true, "skipLibCheck": true }, "include": ["**/*.ts"] }\n',
    ...files,
  };
  for (const [file, text] of Object.entries(all)) {
    mkdirSync(path.dirname(path.join(directory, file)), { recursive: true });
    writeFileSync(path.join(directory, file), text);
  }
  return directory;
}

/** The transform of one file of the project by a plugin instance of this host. */
function transformed(directory: string, file: string, code: string, framework: string, observation = false) {
  const host = createHost({ observation }, framework);
  host.flags.bundlerRoot = directory;
  try {
    const result = transformModule(host, {}, code, path.join(directory, file));
    if (result === undefined || result.map == null) throw new Error(`${file} was not transformed`);
    return { code: result.code, map: result.map };
  } finally {
    closeInstance(host, 'free');
  }
}

const SHAPES = `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
export class Db {}
export const parent = defineBuilderConfig({ name: 'P', injections: [{ token: Db }] });
export const child = defineBuilderConfig({ name: 'C', useContainer: parent, injections: [] });
export interface Req { id: string }
export const req = useInterface<Req>();
export const scoped = defineBuilderConfig({ name: 'S', scopeInputs: [req], injections: [] });
export const scopedChild = defineBuilderConfig({ name: 'SC', useContainer: parent, scopeInputs: [req], injections: [] });
export interface Held { read(): unknown }
export const held = useInterface<Held>();
export const life = defineBuilderConfig({
  name: 'Life',
  useContainer: parent,
  runtime: { profile: 'minimal' },
  injections: [
    { token: useInterface<Held>(), useFactory: true, dependencies: [], provider: async (ctx) => {
      // A context is read while its factory runs: both members come from the parameters of its class.
      const seen = [ctx.signal.aborted, typeof ctx.resolve];
      return { read: () => seen };
    } },
  ],
});
`;

/** Constructs what the file exports and reads back what each constructor was given. */
const READ = `const { parent, child, Db, req, scoped, scopedChild, held, life } = await import('./app.ts');
const observed = [];
// \`observe\` is there with the observation alone.
parent.observe?.((event) => observed.push(event.containerId));
parent.resolve(Db);
const given = { values: [{ token: req, useValue: { id: 'r1' } }] };
const one = scoped.createScope(given);
const two = scopedChild.createScope(given);
await life.initialize();
console.log(JSON.stringify({
  parent: parent.name,
  child: [child.name, child.legacy[0] === parent],
  scoped: [one.name, one.resolve(req).id],
  scopedChild: [two.name, two.legacy[0] === parent, two.resolve(req).id],
  life: [life.name, life.legacy[0] === parent, life.resolve(held).read()],
  observed: observed[0],
}));
`;

const PARTIAL = `import { definePartialConfig, useInterface } from '@djodjonx/neosyringe';
import { Greeter } from './greeter.ts';
import type { IBroken, IGreets } from './greets.ts';
export const partial = definePartialConfig({ injections: [
  { token: useInterface<IGreets>(), provider: Greeter },
  { token: useInterface<IBroken>(), useFactory: true, dependencies: [], provider: (): IBroken => {
    throw new Error('boom');
  } },
] });
`;

const EXTENDING = `import { defineBuilderConfig } from '@djodjonx/neosyringe';
import { partial } from '../lib/partial.ts';
export const container = defineBuilderConfig({ name: 'App', extends: [partial], injections: [] });
`;

/** The 1-based line and the 0-based column where `part` starts in `text`. */
function positionOf(text: string, part: string): { line: number; column: number } {
  const lines = text.slice(0, text.indexOf(part)).split('\n');
  return { line: lines.length, column: lines.at(-1)?.length ?? 0 };
}

describe('the edits of the register entry', () => {
  it('each constructor shape strips and runs', () => {
    // Without the observation, the minimal container with an async factory is a derived class: its assignments follow
    // `super(...)`. With it, the observation class has a constructor of its own.
    for (const observation of [false, true]) {
      const directory = project({ 'app.ts': SHAPES, 'read.mjs': READ });
      const output = transformed(directory, 'app.ts', SHAPES, 'node', observation);
      expect(output.code.includes('extends __neoSharedAsyncLife'), 'the derived shape').toBe(!observation);

      let refused: string | undefined;
      let stripped = '';
      try {
        stripped = stripTypeScriptTypes(output.code, { mode: 'strip' });
      } catch (error) {
        refused = error instanceof Error ? error.message : String(error);
      }
      expect(refused).toBeUndefined();
      writeFileSync(path.join(directory, 'app.ts'), stripped);
      const ran = spawnSync(process.execPath, ['read.mjs'], { cwd: directory, encoding: 'utf8', timeout: 60_000 });

      expect(ran.status, ran.stderr).toBe(0);
      expect(JSON.parse(ran.stdout)).toEqual({
        parent: 'P',
        child: ['C', true],
        scoped: ['S', 'r1'],
        scopedChild: ['SC', true, 'r1'],
        life: ['Life', true, [false, 'function']],
        // The id of the container, a hash of its declaration.
        ...(observation ? { observed: expect.stringMatching(/^[0-9a-f]{24}$/) } : {}),
      });
    }
  }, 120_000);

  it('imports get extensions, copies keep place', async () => {
    const directory = project({
      'lib/greeter.ts': "export class Greeter { greet() { return 'hi'; } }\n",
      'lib/greets.ts': 'export interface IGreets { greet(): string }\nexport interface IBroken { n: number }\n',
      'lib/partial.ts': PARTIAL,
      'src/app.ts': EXTENDING,
    });

    for (const framework of ['node', 'deno']) {
      const output = transformed(directory, 'src/app.ts', EXTENDING, framework);
      expect(output.code, framework).toMatch(/from '\.\.\/lib\/greeter\.ts';/);
      // The factory copied from the partial stands where it stood in that file.
      const at = originalPositionFor(new TraceMap(output.map), positionOf(output.code, "throw new Error('boom')"));
      expect(at.source, framework).toMatch(/lib[\\/]partial\.ts$/);
      expect({ line: at.line, column: at.column }, framework).toEqual(positionOf(PARTIAL, "throw new Error('boom')"));
    }
    expect(transformed(directory, 'src/app.ts', EXTENDING, 'vite').code).toMatch(/from '\.\.\/lib\/greeter';/);

    const PASS = '../src/directEdits';
    const { directEdits } = await import(/* @vite-ignore */ PASS) as { directEdits: Pass };
    const file = path.join(directory, 'src/app.ts');
    const text = 'class A { constructor(private a: number) {} }\nconst b = COPY;';
    const changed = { start: 0, end: 0, text, copies: [{ gen: text.indexOf('COPY'), orig: 7, length: 4 }] };
    const same = { start: 0, end: 0, text: "import * as x from '../lib/greeter.ts';\nclass B { constructor(a: number) {} }" };

    const [first, second] = directEdits([changed, same], file, 'node');

    const copy = first?.copies?.[0];
    expect(first?.text).not.toContain('private a: number) {');
    expect(first?.text.slice(copy?.gen, (copy?.gen ?? 0) + (copy?.length ?? 0))).toBe('COPY');
    expect(copy?.orig).toBe(7);
    expect(second).toBe(same);
    // Deno transforms the types itself: its constructors stay.
    expect(directEdits([changed], file, 'deno')[0]).toBe(changed);
  }, 120_000);
});
