import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { executeFixture } from './helpers/execute-fixture';

// What a page says the build accepts or refuses, next to what the build does. Needs a fresh `pnpm build`.

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const cli = path.join(repoRoot, 'packages/cli/dist/index.mjs');

let scratch: string[] = [];

afterEach(() => {
  for (const dir of scratch) rmSync(dir, { recursive: true, force: true });
  scratch = [];
});

function read(file: string): string {
  return readFileSync(path.join(repoRoot, file), 'utf8');
}

/** `neosyringe-check` on a project of these files. */
function check(files: Readonly<Record<string, string>>): { status: number | null; text: string } {
  const dir = mkdtempSync(path.join(tmpdir(), 'page-claims-'));
  scratch.push(dir);
  mkdirSync(path.join(dir, 'src'));
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(dir, 'src', name), text);
  const runtime = path.join(repoRoot, 'packages/neosyringe').replace(/\\/g, '/');
  writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify({
    compilerOptions: { strict: true, target: 'ES2022', module: 'ESNext', moduleResolution: 'bundler', noEmit: true, skipLibCheck: true, types: [], paths: { '@djodjonx/neosyringe': [runtime] } },
    include: ['src'],
  }));
  const ran = spawnSync(process.execPath, [cli], { cwd: dir, encoding: 'utf8' });
  return { status: ran.status, text: `${ran.stdout}\n${ran.stderr}` };
}

/** The entry of the error reference whose heading is `heading`, up to the next one of level 2 or 3. */
function entry(heading: string): string {
  const [found = ''] = read('docs/api/errors.md').split(/^(?=#{2,3} )/m).filter((text) => text.startsWith(`${heading}\n`));
  expect(found, heading).not.toBe('');
  return found;
}

const container = (name: string, variable: string): string => `import { defineBuilderConfig } from '@djodjonx/neosyringe';
export class ${variable}Service {}
export const ${variable} = defineBuilderConfig({ name: '${name}', injections: [{ token: ${variable}Service }] });
`;

describe('what the pages say of the build', () => {
  it('a container name is unique in its file', () => {
    const oneFile = check({ 'a.ts': `${container('Same', 'a')}${container('Same', 'b').split('\n').slice(1).join('\n')}` });
    expect(oneFile.text).toContain('NEO_DUPLICATE_PROVIDER');
    const said = "Duplicate container name 'Same' in this file.";
    expect(oneFile.text).toContain(said);

    const page = read('docs/guide/multi-containers.md');
    expect(page).toContain(said.replace("'Same'", "'UserModule'"));
    expect(page).toContain('](/api/errors#neo-duplicate-provider)');
    expect(page).not.toContain('Nothing checks the name');
    const [usage = ''] = read('packages/neosyringe/USAGE.md').split('\n').filter((line) => line.startsWith('- **Multiple containers in one file'));
    expect(usage).toContain('unique in its file');
    expect(usage).not.toContain('has no effect on correctness');
  });

  it('two files may share a container name', () => {
    expect(check({ 'a.ts': container('Same', 'a'), 'b.ts': container('Same', 'b') }).status, 'two files').toBe(0);
    const sentences = read('docs/guide/multi-containers.md').split(/(?<=\.)\s+/);
    expect(sentences.filter((sentence) => /two files may share a name/i.test(sentence))).toHaveLength(1);
  });

  it('the pages name the tokens useValue takes', () => {
    const source = `import { defineBuilderConfig, useProperty } from '@djodjonx/neosyringe';
export class Api { constructor(private readonly url: string) {} at(): string { return this.url; } }
export const app = defineBuilderConfig({ injections: [{ token: Api }, { token: useProperty<string>(Api, 'url'), useValue: '/api' }] });
`;
    const accepted = check({ 'app.ts': source }).status === 0;

    const line = (text: string, start: string): string => text.split('\n').find((found) => found.startsWith(start)) ?? '';
    const claims = {
      'registering.md': line(read('docs/guide/registering.md'), '`useValue` takes'),
      'errors.md': line(entry('### `useValue` with a class token'), '`useValue` only works'),
      'USAGE.md': line(read('packages/neosyringe/USAGE.md'), '- **`useValue` only works'),
    };
    for (const [page, claim] of Object.entries(claims)) {
      expect(claim, page).toContain('interface token');
      expect(/interface tokens?[^.]*\b(?:and|or)\b[^.]*property token/.test(claim), `${page} says useValue takes a property token`).toBe(accepted);
    }
  });

  it("validation: 'compatible' keeps the errors of a factory", async () => {
    const factory = (rest: string): string => `import { defineBuilderConfig } from '@djodjonx/neosyringe';
class Logger {}
class Report {}
export const app = defineBuilderConfig({ injections: [{ token: Logger }, { token: Report, useFactory: true, ${rest} }] });
`;
    const sources = {
      NEO_FACTORY_DEPENDENCIES_REQUIRED: factory('provider: () => new Report()'),
      NEO_UNDECLARED_FACTORY_DEP: factory('dependencies: [], provider: (ctx) => { ctx.resolve(Logger); return new Report(); }'),
    };
    for (const [code, source] of Object.entries(sources)) {
      const outcome = await executeFixture(source, { validation: 'compatible' });
      expect(outcome, code).toMatchObject({ phase: 'build' });
      if (outcome.phase === 'build') expect(outcome.diagnostic).toContain(code);

      const text = entry(`## ${code}`);
      expect(text, code).toContain("`validation: 'compatible'` changes nothing here");
      expect(text, code).not.toMatch(/`compatible` it is a warning|'compatible'` does not check/);
    }
    expect(read('docs/api/types.md')).not.toContain("`validation: 'compatible'` does not check");
  });

  it('no option of the tools gives NEO_CLOSED_REQUIRES_STRICT', async () => {
    const closed = (key: string): string => `import { defineBuilderConfig } from '@djodjonx/neosyringe';
class App {}
const app = defineBuilderConfig({ ${key} optimization: { mode: 'closed', roots: [App] }, injections: [{ token: App }] });
export const run = () => app.resolve(App).constructor.name;
`;
    // The option of the plugin, and the key in the config the page used to show.
    for (const key of ['', "validation: 'compatible',"]) {
      expect(await executeFixture(closed(key), { validation: 'compatible' }), key).toMatchObject({ phase: 'ok', value: 'App' });
    }
    const text = entry('## NEO_CLOSED_REQUIRES_STRICT');
    expect(text).not.toMatch(/defineBuilderConfig\(\{ validation/);
    expect(text).toContain('The plugin, the CLI and the editor never give it');
  });

  it('a manual resolve of a token the container does not have is a build error', () => {
    const ran = check({ 'app.ts': `${container('App', 'app')}class Other {}\nexport const other = () => app.resolve(Other);\n` });
    expect(ran.status).toBe(1);
    expect(ran.text).toContain("NEO_MISSING_PROVIDER: 'Other' is not in container");
    const text = entry('### Service not found');
    expect(text).not.toContain("isn't checked at build time");
    expect(text).toContain('](/guide/resolving#where-the-build-checks-resolve)');
  });
});
