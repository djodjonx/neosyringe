import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * An interface token the build cannot follow to its `useInterface<T>()` call (here: read by destructuring) is a
 * positioned `NEO_TOKEN_UNSUPPORTED` from the built binary, at the token and not at the registration around it.
 */

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const cli = path.join(repoRoot, 'packages/cli/dist/index.mjs');
const neosyringeTypes = path.join(repoRoot, 'packages/neosyringe/dist/index.d.mts');
const scratch: string[] = [];
const TEST_TIMEOUT = 30_000;

const HEAD = [
  "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';",
  'export interface ILogger { log(): string }',
  "export class ConsoleLogger implements ILogger { log(): string { return 'log'; } }",
  'const TOKENS = { Logger: useInterface<ILogger>() } as const;',
  'const { Logger } = TOKENS;',
];

const REGISTRATION = [...HEAD, "export const container = defineBuilderConfig({ injections: [{ token: Logger, provider: ConsoleLogger }] });", ''].join('\n');

const USE_SITE = [
  ...HEAD,
  'export const container = defineBuilderConfig({ injections: [] });',
  'export const found = container.resolve(Logger);',
  '',
].join('\n');

function positionOf(text: string, needle: string): { line: number; column: number } {
  const at = text.indexOf(needle);
  return { line: text.slice(0, at).split('\n').length, column: at - text.lastIndexOf('\n', at) };
}

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function project(files: Record<string, string>): string {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-token-object-')));
  scratch.push(root);
  writeFileSync(path.join(root, 'tsconfig.json'), JSON.stringify({
    compilerOptions: {
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'Bundler',
      strict: true,
      skipLibCheck: true,
      types: [],
      noEmit: true,
      paths: { '@djodjonx/neosyringe': [neosyringeTypes] },
    },
    include: ['src'],
  }));
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    writeFileSync(path.join(root, name), text);
  }
  return root;
}

interface Entry { code?: string; severity?: string; file: string; line: number; column: number; message: string }

function report(root: string): { status: number | null; errors: Entry[]; text: string } {
  const json = spawnSync(process.execPath, [cli, '--json'], { cwd: root, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
  const text = spawnSync(process.execPath, [cli], { cwd: root, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
  const parsed = JSON.parse(json.stdout) as { errors: Entry[] };
  return { status: json.status, errors: parsed.errors, text: `${text.stdout}${text.stderr}` };
}

describe('the CLI reports a token it cannot follow', { timeout: TEST_TIMEOUT }, () => {
  it('the CLI reports the refused token', () => {
    const root = project({ 'src/registration.ts': REGISTRATION, 'src/use-site.ts': USE_SITE });
    const ran = report(root);

    expect(ran.status).toBe(1);
    const refused = ran.errors.filter((error) => error.code === 'NEO_TOKEN_UNSUPPORTED');
    expect(refused.map((error) => error.file).sort()).toEqual(['src/registration.ts', 'src/use-site.ts']);
    const registration = positionOf(REGISTRATION, 'Logger, provider');
    const useSite = positionOf(USE_SITE, 'Logger);');
    const byFile = (file: string): Entry | undefined => refused.find((error) => error.file === file);
    expect({ line: byFile('src/registration.ts')?.line, column: byFile('src/registration.ts')?.column }).toEqual(registration);
    expect({ line: byFile('src/use-site.ts')?.line, column: byFile('src/use-site.ts')?.column }).toEqual(useSite);
    expect(byFile('src/use-site.ts')?.severity).toBe('error');
    expect(ran.text).toContain(`src/use-site.ts:${useSite.line}:${useSite.column} error NEO_TOKEN_UNSUPPORTED`);
  });
});
