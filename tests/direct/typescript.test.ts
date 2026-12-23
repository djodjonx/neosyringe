import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cliIn, compilerFor, installTypeScript, type Line } from '../bun/typescript-sandbox';
import { findRuntime } from './binary';
import { directSandbox, launch, project, releaseDirect, run, type DirectSandbox, type Ran } from './project';

/**
 * The TypeScript the built packages take on the runtime of the suite. Deno takes 5.9 and 6.0: the esbuild plugin, the CLI and
 * the `register` entry refuse 7.1 before anything reads it. The esbuild plugin and the CLI run on every Deno, the entry from
 * 2.8.3. Node takes 7.1 too.
 */

const TIMEOUT = 300_000;
const runtime = findRuntime();
const atLeast = (version: string): boolean => runtime.version.localeCompare(version, 'en', { numeric: true }) >= 0;

/** A container with one class: the program prints `said`. */
const app = (said: string): string => `import { defineBuilderConfig } from '@djodjonx/neosyringe';
class Greeter { greet() { return '${said}'; } }
export const container = defineBuilderConfig({ name: 'App', injections: [{ token: Greeter }] });
console.log(container.resolve(Greeter).greet());
`;

/** One esbuild build with the plugin. Deno reads it from the project folder, which lists what it imports. */
const BUILD = `import * as esbuild from 'esbuild';
import { neoSyringePlugin } from '@djodjonx/neosyringe-plugin';
await esbuild.build({ entryPoints: ['main.ts'], bundle: true, format: 'esm', outfile: 'out/main.js', plugins: [neoSyringePlugin.esbuild()] });
console.log('built');
`;

const MANIFEST = JSON.stringify({ type: 'module', dependencies: { '@djodjonx/neosyringe': '*', '@djodjonx/neosyringe-plugin': '*', esbuild: '*' } });

const refusal = `NEO_TYPESCRIPT_UNSUPPORTED: NeoSyringe supports typescript ~5.9.3 || ~6.0.3 on Deno; found 7.1.2 on Deno ${runtime.version}. Install a supported version: deno add -D "npm:typescript@~6.0.3".`;

const opened: DirectSandbox[] = [];

afterEach(() => {
  for (const made of opened.splice(0)) releaseDirect(made);
});

/** A sandbox with the TypeScript of the line and the CLI, and a project in it. */
function open(line: Line): { made: DirectSandbox; cli: string; directory: string } {
  const made = directSandbox(runtime, compilerFor(line));
  opened.push(made);
  installTypeScript(made.sandbox, line);
  return { made, cli: cliIn(made.sandbox), directory: project(made, 'app', { 'main.ts': app(line), 'build.mjs': BUILD, 'package.json': MANIFEST }) };
}

/** Runs a file of the project with the runtime, with every permission on Deno. */
const start = (made: DirectSandbox, cwd: string, file: string): Ran => launch(made, cwd, runtime.name === 'deno' ? ['run', '-A', file] : [file]);

/** Runs the CLI of the sandbox. Without `manual`, Deno wants each dependency of the CLI listed in the project. */
const cliRun = (made: DirectSandbox, cwd: string, cli: string, args: readonly string[] = []): Ran =>
  launch(made, cwd, [...(runtime.name === 'deno' ? ['run', '-A', '--node-modules-dir=manual'] : []), cli, ...args]);

const all = (ran: Ran): string => `${ran.stdout}${ran.stderr}`;

/** The build succeeds, its bundle prints, the check passes, and nothing names the refusal. */
function buildsAndChecks(line: Line): void {
  const { made, cli, directory } = open(line);

  const built = start(made, directory, 'build.mjs');
  const bundle = start(made, directory, path.join('out', 'main.js'));
  const check = cliRun(made, directory, cli);

  expect(built.stdout, `${line} ${built.stderr}`).toBe('built\n');
  expect(built.status, line).toBe(0);
  expect(bundle.stdout, `${line} ${bundle.stderr}`).toBe(`${line}\n`);
  expect(check.stdout, `${line} ${check.stderr}`).toContain('✅ Validation passed! No errors found.');
  expect(check.status, line).toBe(0);
  expect(`${all(built)}${all(check)}`, line).not.toContain('NEO_TYPESCRIPT_UNSUPPORTED');
}

if (runtime.name === 'deno') {
  describe(`TypeScript on Deno ${runtime.version}`, () => {
    it('esbuild stops on TypeScript 7.1.2 on Deno', () => {
      const { made, directory } = open('7.1');

      const built = start(made, directory, 'build.mjs');

      expect(all(built)).not.toContain('file descriptor');
      expect(all(built)).toContain(refusal);
      expect(built.status).not.toBe(0);
    }, TIMEOUT);

    it('the CLI stops on TypeScript 7.1.2 on Deno', () => {
      const { made, cli, directory } = open('7.1');

      const check = cliRun(made, directory, cli);
      const json = cliRun(made, directory, cli, ['--json']);
      const doctor = cliRun(made, directory, cli, ['doctor']);

      for (const ran of [check, json, doctor]) expect(all(ran)).not.toContain('file descriptor');
      expect(check.stderr).toContain(`❌ ${refusal}\n`);
      expect(check.status).toBe(1);
      expect(JSON.parse(json.stdout)).toMatchObject({ ok: false, fatal: refusal });
      expect(json.status).toBe(1);
      expect(doctor.stdout.split('\n')).toContain(`ERROR    binding: no compiler binding is selected: ${refusal}`);
      expect(doctor.status).toBe(1);
    }, TIMEOUT);

    it('TypeScript 5.9 and 6.0.3 build and check on Deno', () => {
      for (const line of ['5.9', '6.0'] as const) buildsAndChecks(line);
    }, TIMEOUT);

    if (atLeast('2.8.3')) {
      it('register stops on TypeScript 7.1.2 on Deno', () => {
        const { made, directory } = open('7.1');

        const ran = run(made, directory, 'main.ts');

        expect(all(ran)).not.toContain('file descriptor');
        expect(all(ran)).toContain(refusal);
        expect(ran.status).not.toBe(0);
      }, TIMEOUT);
    }
  });
} else {
  describe(`TypeScript on Node ${runtime.version}`, () => {
    it('TypeScript 7.1.2 builds and checks on Node', () => {
      buildsAndChecks('7.1');
    }, TIMEOUT);
  });
}
