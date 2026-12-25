import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { skipOnNative } from './helpers/native-skip';
import { removeTree } from './helpers/remove-tree';

// The samples of "Migrate from another DI library" built by `tsc` with the ts-patch transformer, then run by Node with the
// real tsyringe and the real InversifyJS. A bundler checks no type: only this route reads the types of the generated code.
// TypeScript 7.1 has the same case in packages/cli/tests/cli-on-ts71.test.ts. Needs `pnpm build`.

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const fromPlugin = createRequire(path.join(REPO, 'packages/unplugin/package.json'));
const LINKED = {
  '@djodjonx/neosyringe': 'packages/neosyringe',
  tsyringe: 'node_modules/tsyringe',
  inversify: 'node_modules/inversify',
  'reflect-metadata': 'node_modules/reflect-metadata',
};
const dirs: string[] = [];

afterEach(async () => {
  for (const dir of dirs.splice(0)) await removeTree(dir);
});

function node(dir: string, ...args: string[]): { status: number | null; output: string } {
  const ran = spawnSync(process.execPath, args, { cwd: dir, encoding: 'utf8' });
  return { status: ran.status, output: ran.stdout + ran.stderr };
}

/** What `run()` of an example answers once `tsc` built it. */
function builtByTsc(example: string): unknown {
  const dir = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'migrate-tsc-')));
  dirs.push(dir);
  cpSync(path.join(REPO, 'examples/migrate', example), path.join(dir, 'src/container.ts'));
  writeFileSync(path.join(dir, 'src/main.ts'), "import { run } from './container.js';\nconsole.log(JSON.stringify(run()));\n");
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'app', type: 'module' }));
  writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify({
    compilerOptions: {
      target: 'ES2022', module: 'NodeNext', moduleResolution: 'NodeNext', lib: ['ES2022', 'DOM'], types: [], strict: true, skipLibCheck: true,
      rootDir: 'src', outDir: 'dist', experimentalDecorators: true, emitDecoratorMetadata: true,
      plugins: [{ transform: path.join(REPO, 'packages/unplugin/dist/transformer.cjs'), transformProgram: true }],
    },
    include: ['src'],
  }));
  for (const [name, target] of Object.entries(LINKED)) {
    mkdirSync(path.dirname(path.join(dir, 'node_modules', name)), { recursive: true });
    symlinkSync(realpathSync(path.join(REPO, target)), path.join(dir, 'node_modules', name), 'junction');
  }
  expect(node(dir, fromPlugin.resolve('ts-patch/bin/tspc.js'), '-p', '.', '--pretty', 'false')).toEqual({ status: 0, output: '' });
  const ran = node(dir, 'dist/main.js');
  expect(ran.status, ran.output).toBe(0);
  return JSON.parse(ran.output);
}

// On 7.1 the built core reads the native package, and the transformer of ts-patch stops on the classic program it is given.
describe.skipIf(skipOnNative('the tsc transformer (ts-patch) is refused on 7.1: cli-on-ts71.test.ts builds these examples there'))('the migrate examples built by tsc', () => {
  it('the tsyringe example', { timeout: 60_000 }, () => {
    expect(builtByTsc('tsyringe/container.ts')).toEqual({
      validToken: true, wrongToken: false, sameInstance: true, sameInService: true, greeting: 'console: hello John',
    });
  });

  it('the phases of the tsyringe migration', { timeout: 60_000 }, () => {
    expect(builtByTsc('tsyringe/phases.ts')).toEqual({ phase1: true, phase2: true, phase3Moved: true, phase3Legacy: true, phase4: 'ServiceB' });
  });

  it('the InversifyJS example', { timeout: 60_000 }, () => {
    expect(builtByTsc('inversify/container.ts')).toEqual({
      sameInstance: true, sameInService: true, rows: ['rows for orders'], report: 'rows for select * from orders',
    });
  });
});
