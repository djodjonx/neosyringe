import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { findBun } from './binary';
import { buildOutput, bunIn, bunSandbox, project, releaseBun, run, type BunSandbox } from './project';
import { cliIn, compilerFor, installTypeScript, typescript6, type Line } from './typescript-sandbox';

/**
 * The TypeScript the built packages take on the Bun of the suite: 5.9 and 6.0 build and check, 7.1 is refused by the plugin
 * and by the CLI before anything reads it.
 */

const TIMEOUT = 300_000;

/** A container with one class: the program prints `said`. */
const app = (said: string): string => `import { defineBuilderConfig } from '@djodjonx/neosyringe';
class Greeter { greet() { return '${said}'; } }
export const container = defineBuilderConfig({ name: 'App', injections: [{ token: Greeter }] });
console.log(container.resolve(Greeter).greet());
`;

const refusal = (): string =>
  `NEO_TYPESCRIPT_UNSUPPORTED: NeoSyringe supports typescript ~5.9.3 || ~6.0.3 on Bun; found 7.1.2 on Bun ${findBun().version}. Install a supported version: bun add -d "typescript@~6.0.3".`;

const opened: BunSandbox[] = [];
const folders: string[] = [];

afterEach(() => {
  for (const made of opened.splice(0)) releaseBun(made);
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

/** A sandbox with the TypeScript of the line and the CLI, and a project in it. */
function open(line: Line): { made: BunSandbox; cli: string; directory: string } {
  const made = bunSandbox(compilerFor(line));
  opened.push(made);
  installTypeScript(made.sandbox, line);
  return { made, cli: cliIn(made.sandbox), directory: project(made, 'app', { 'main.ts': app(line) }) };
}

const BUILD = [{ entrypoints: ['main.ts'], outdir: 'out' }];

describe(`TypeScript on Bun ${findBun().version}`, () => {
  it('Bun.build stops on TypeScript 7.1.2', () => {
    const { made, directory } = open('7.1');

    const { built, output } = buildOutput(made, directory, BUILD);

    expect(output).not.toContain('_handle');
    expect(built).toEqual([{ success: false, message: expect.stringContaining(refusal()) }]);
  }, TIMEOUT);

  it('the CLI stops on TypeScript 7.1.2 on Bun', () => {
    const { made, cli, directory } = open('7.1');

    const check = bunIn(made, directory, [cli]);
    const json = bunIn(made, directory, [cli, '--json']);
    const doctor = bunIn(made, directory, [cli, 'doctor']);

    for (const ran of [check, json, doctor]) expect(`${ran.stdout}${ran.stderr}`).not.toContain('_handle');
    expect(check.stderr).toContain(`❌ ${refusal()}\n`);
    expect(check.status).toBe(1);
    expect(JSON.parse(json.stdout)).toMatchObject({ ok: false, fatal: refusal() });
    expect(json.status).toBe(1);
    expect(doctor.stdout.split('\n')).toContain(`ERROR    binding: no compiler binding is selected: ${refusal()}`);
    expect(doctor.status).toBe(1);
  }, TIMEOUT);

  it('TypeScript 5.9 and 6.0.3 build and check on Bun', () => {
    for (const line of ['5.9', '6.0'] as const) {
      const { made, cli, directory } = open(line);

      const { built, output } = buildOutput(made, directory, BUILD);
      const bundle = run(made, path.join(directory, 'out/main.js'));
      const check = bunIn(made, directory, [cli]);

      expect(built, line).toEqual([{ success: true, message: '' }]);
      expect(bundle.stdout, line).toBe(`${line}\n`);
      expect(check.stdout, `${line} ${check.stderr}`).toContain('✅ Validation passed! No errors found.');
      expect(check.status, line).toBe(0);
      expect(`${output}${check.stdout}${check.stderr}`, line).not.toContain('NEO_TYPESCRIPT_UNSUPPORTED');
    }
  }, TIMEOUT);

  it('a missing or wrong TypeScript 6 fails', () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'typescript-6-'));
    folders.push(folder);
    const asked = { NEOSYRINGE_TYPESCRIPT_6: folder };

    expect(() => typescript6({})).toThrow('NEOSYRINGE_TYPESCRIPT_6 is not set');
    expect(() => typescript6(asked)).toThrow(`NEOSYRINGE_TYPESCRIPT_6: no package is at ${folder}.`);
    writeFileSync(path.join(folder, 'package.json'), '{"version":"5.9.3"}');
    expect(() => typescript6(asked)).toThrow('NEOSYRINGE_TYPESCRIPT_6 is TypeScript 5.9.3, 6.0.x is needed');
    writeFileSync(path.join(folder, 'package.json'), '{"version":"6.0.3"}');
    expect(typescript6(asked)).toBe(folder);
  });
});
