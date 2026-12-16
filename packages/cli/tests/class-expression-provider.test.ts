import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const cli = path.join(repoRoot, 'packages/cli/dist/index.mjs');
const neosyringeTypes = path.join(repoRoot, 'packages/neosyringe/dist/index.d.mts');
const scratch: string[] = [];
const TEST_TIMEOUT = 60_000;

const HEAD = [
  "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';",
  'export interface IFoo { bar?: unknown }',
  'export class Bar {}',
  'export class Base { constructor(public bar: Bar) {} }',
].join('\n');

const FIX_UNSUPPORTED = 'Rewrite this option in the form the message above accepts: the build reads only forms it can resolve without running your code.';

interface JsonError {
  code: string;
  file: string;
  line: number;
  column: number;
  message: string;
  chain?: string[];
  hint?: string;
}

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function write(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

function project(body: string): { root: string; text: string } {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-class-expression-')));
  scratch.push(root);
  write(path.join(root, 'tsconfig.json'), JSON.stringify({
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
  const text = `${HEAD}\n${body}\n`;
  write(path.join(root, 'src/container.ts'), text);
  return { root, text };
}

function check(root: string): { status: number | null; errors: JsonError[] } {
  const ran = spawnSync(process.execPath, [cli, '--json'], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, NO_COLOR: '1' },
  });
  const report = JSON.parse(ran.stdout) as { errors: JsonError[] };
  return { status: ran.status, errors: report.errors };
}

function positionOf(text: string, needle: string): { line: number; column: number } {
  const offset = text.indexOf(needle);
  const before = text.slice(0, offset).split('\n');
  return { line: before.length, column: (before[before.length - 1] ?? '').length + 1 };
}

const container = (provider: string, extra = ''): string =>
  `export const c = defineBuilderConfig({ name: 'A', injections: [${extra}{ token: useInterface<IFoo>(), provider: ${provider} }] });`;

describe('class expression provider, built CLI', { timeout: TEST_TIMEOUT }, () => {
  it('CLI gives the build verdict', () => {
    for (const expression of [
      'const FooImpl = class implements IFoo { constructor(public bar: Bar) {} };',
      'const FooImpl = class extends Base implements IFoo {};',
    ]) {
      const { root, text } = project(`${expression}\n${container('FooImpl')}`);
      const ran = check(root);
      expect(ran.status, expression).toBe(1);
      expect(ran.errors, expression).toHaveLength(1);
      expect(ran.errors[0], expression).toMatchObject({
        code: 'NEO_MISSING_PROVIDER',
        file: 'src/container.ts',
        ...positionOf(text, 'token: useInterface<IFoo>(), provider: FooImpl'),
        chain: ['IFoo', 'Bar'],
      });
      expect(ran.errors[0]?.message, expression).toContain("'Bar'");
      expect(ran.errors[0]?.hint, expression).toMatch(/^Register 'Bar' in the same container as 'IFoo'/);
    }

    const unreadable = [
      { provider: 'Mixed', source: 'function WithLog<T extends new (...args: any[]) => object>(base: T) { return class extends base {}; }\nconst Mixed = WithLog(Base);' },
      { provider: 'Ext1', source: 'declare const Ext1: new (bar: Bar) => IFoo;' },
      { provider: 'Alias', source: 'class FooDecl implements IFoo { constructor(public bar: Bar) {} }\nconst Alias = FooDecl;' },
    ];
    for (const { provider, source } of unreadable) {
      const { root, text } = project(`${source}\n${container(provider)}`);
      const ran = check(root);
      expect(ran.status, provider).toBe(1);
      expect(ran.errors, provider).toHaveLength(1);
      expect(ran.errors[0], provider).toMatchObject({
        code: 'NEO_CONFIG_UNSUPPORTED',
        file: 'src/container.ts',
        ...positionOf(text, `${provider} }] });`),
        hint: FIX_UNSUPPORTED,
      });
      expect(ran.errors[0]?.message, provider).toContain(`'${provider}'`);
      expect(ran.errors[0]?.message, provider).toMatch(/constructor cannot be read/);
    }

    const registered = project(`const FooImpl = class implements IFoo { constructor(public bar: Bar) {} };\n${container('FooImpl', '{ token: Bar }, ')}`);
    const clean = check(registered.root);
    expect(clean.status, 'Bar registered').toBe(0);
    expect(clean.errors, 'Bar registered').toEqual([]);
  });
});
