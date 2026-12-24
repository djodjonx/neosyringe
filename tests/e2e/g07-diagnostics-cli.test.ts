import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// G07 stage G: the same error in the CLI text, the CLI JSON and the language service plugin.
// Spawns the built CLI and loads the built LSP plugin, so it needs a fresh `pnpm build`.

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const cli = path.join(repoRoot, 'packages/cli/dist/index.mjs');
const lspRequire = createRequire(path.join(repoRoot, 'packages/lsp/package.json'));

const STUB = `
  import { defineBuilderConfig } from '@djodjonx/neosyringe';
  function defineBuilderConfig(config: any) { return config; }
`;

// The provider is declared in b.ts, re-exported by barrel.ts and registered in app.ts.
const B_SOURCE = `
  export interface Absent { n: number }
  export class Needy { constructor(dep: Absent) {} }
`;
const BARREL_SOURCE = "export { Needy, type Absent } from './b';\n";
const APP_SOURCE = `${STUB}
  import { Needy } from './barrel';
  class CycA { constructor(b: CycB) {} }
  class CycB { constructor(c: CycC) {} }
  class CycC { constructor(a: CycA) {} }
  export const needy = defineBuilderConfig({
    name: 'Needy',
    injections: [
      { token: Needy },
    ],
  });
  export const cyc = defineBuilderConfig({ name: 'Cyc', injections: [{ token: CycA }, { token: CycB }, { token: CycC }] });
`;

interface JsonError {
  code: string;
  severity: string;
  file: string;
  line: number;
  column: number;
  type: string;
  message: string;
  containerName?: string;
  containerFile?: string;
  token?: string;
  chain?: string[];
  hint?: string;
}

interface JsonReport {
  schemaVersion: number;
  ok: boolean;
  errorCount: number;
  errors: JsonError[];
}

let scratch = '';
let project = '';

/** 1-based line and column of the first `needle` in `text`. */
function positionOf(text: string, needle: string): { line: number; column: number } {
  const offset = text.indexOf(needle);
  expect(offset, `missing ${needle}`).toBeGreaterThanOrEqual(0);
  const before = text.slice(0, offset).split('\n');
  return { line: before.length, column: (before[before.length - 1] ?? '').length + 1 };
}

function runCli(args: string[]): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, [cli, ...args], { cwd: project, encoding: 'utf8' });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

function jsonReport(): JsonReport {
  return JSON.parse(runCli(['--json']).stdout) as JsonReport;
}

function errorOf(report: JsonReport, code: string): JsonError {
  const found = report.errors.find((item) => item.code === code);
  if (!found) throw new Error(`no ${code} in ${JSON.stringify(report.errors.map((item) => item.code))}`);
  return found;
}

function messageOf(diagnostic: ts.Diagnostic): string {
  return typeof diagnostic.messageText === 'string' ? diagnostic.messageText : diagnostic.messageText.messageText;
}

describe('G07 actionable diagnostics, CLI text / JSON / LSP', () => {
  beforeAll(() => {
    scratch = mkdtempSync(path.join(tmpdir(), 'g07-diagnostics-'));
    project = path.join(scratch, 'app');
    mkdirSync(path.join(project, 'src'), { recursive: true });
    writeFileSync(path.join(project, 'tsconfig.json'), JSON.stringify({
      compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', strict: true, noEmit: true, lib: ['ES5'], types: [], skipLibCheck: true },
      include: ['src/**/*.ts'],
    }));
    writeFileSync(path.join(project, 'src/b.ts'), B_SOURCE);
    writeFileSync(path.join(project, 'src/barrel.ts'), BARREL_SOURCE);
    writeFileSync(path.join(project, 'src/app.ts'), APP_SOURCE);
  });

  afterAll(() => {
    rmSync(scratch, { recursive: true, force: true });
  });

  it('G07-P1 the text report prints code, dependency chain and a targeted fix for a missing provider and a cycle', () => {
    const result = runCli([]);
    const needy = positionOf(APP_SOURCE, 'token: Needy');
    // A cycle is reported at the whole registration of the last token of the chain, a missing provider at its `token` property.
    const lastCycle = positionOf(APP_SOURCE, '{ token: CycC }');

    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`src/app.ts:${needy.line}:${needy.column} error NEO_MISSING_PROVIDER`);
    expect(result.stderr).toContain('Dependency chain: Needy -> Absent');
    expect(result.stderr).toMatch(/^Fix: .*'Absent'.*'Needy'/m);
    expect(result.stderr).toContain(`src/app.ts:${lastCycle.line}:${lastCycle.column} error NEO_CYCLE`);
    expect(result.stderr).toContain('Dependency chain: CycA -> CycB -> CycC -> CycA');
    expect(result.stderr).toMatch(/^Fix: .*cycle/im);
  });

  it('G07-M6 the fatal JSON is the example of the CLI reference', () => {
    const empty = path.join(scratch, 'empty');
    mkdirSync(empty, { recursive: true });
    const run = spawnSync(process.execPath, [cli, '--json'], { cwd: empty, encoding: 'utf8' });
    const printed = JSON.parse(run.stdout) as Record<string, unknown>;
    const guide = readFileSync(path.join(repoRoot, 'docs/api/cli.md'), 'utf8');

    expect(run.status).toBe(1);
    expect(Object.keys(printed)).toEqual(['schemaVersion', 'ok', 'errorCount', 'errors', 'fatal']);
    expect(guide).toContain(JSON.stringify({ ...printed, fatal: '<message>' }));
  });

  it('G07-P2 the JSON report returns code, position, chain and hint as fields and keeps the existing ones', () => {
    const report = jsonReport();
    const needy = positionOf(APP_SOURCE, 'token: Needy');
    const missing = errorOf(report, 'NEO_MISSING_PROVIDER');

    expect(report.schemaVersion).toBe(1);
    expect(missing).toMatchObject({
      code: 'NEO_MISSING_PROVIDER',
      severity: 'error',
      file: 'src/app.ts',
      line: needy.line,
      column: needy.column,
      type: 'missing',
      containerName: 'Needy',
      containerFile: 'src/app.ts',
      token: 'Absent',
      chain: ['Needy', 'Absent'],
    });
    expect(missing.hint).toBeDefined();
    expect(missing.hint).toMatch(/'Absent'.*'Needy'/);
    expect(errorOf(report, 'NEO_CYCLE').chain).toEqual(['CycA', 'CycB', 'CycC', 'CycA']);
    expect(errorOf(report, 'NEO_CYCLE').hint).toBeDefined();
    expect(errorOf(report, 'NEO_CYCLE').hint).toMatch(/cycle/i);
  });

  it('G07-P2 the text fix line and the JSON hint are the same sentence', () => {
    const text = runCli([]).stderr;
    const missing = errorOf(jsonReport(), 'NEO_MISSING_PROVIDER');

    expect(missing.hint).toBeDefined();
    expect(text).toContain(`Fix: ${missing.hint}`);
  });

  it('G07-P4 the position is the registration in app.ts, through a re-export, not the start of defineBuilderConfig', () => {
    const registration = positionOf(APP_SOURCE, 'token: Needy');
    const configStart = positionOf(APP_SOURCE, 'defineBuilderConfig({\n    name: \'Needy\'');
    const missing = errorOf(jsonReport(), 'NEO_MISSING_PROVIDER');
    const text = runCli([]).stderr;

    expect(registration.line).not.toBe(configStart.line);
    expect(text.split('\n')).toContain(`src/app.ts:${registration.line}:${registration.column} error NEO_MISSING_PROVIDER`);
    expect({ line: missing.line, column: missing.column }).toEqual(registration);
  });

  it('G07-P3 the language service plugin reports the same code and source, with the chain and the fix of the CLI', () => {
    const program = ts.createProgram([path.join(project, 'src/app.ts')], {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      strict: true,
      noEmit: true,
      lib: ['lib.es5.d.ts'],
      types: [],
      skipLibCheck: true,
    });
    const appFile = path.join(project, 'src/app.ts');
    const sourceFile = program.getSourceFile(appFile);
    if (!sourceFile) throw new Error('missing app.ts in the program');
    const init: (modules: { typescript: typeof ts }) => { create: (info: never) => ts.LanguageService } = lspRequire('./dist/index.cjs');
    const plugin = init({ typescript: ts });
    const service = plugin.create({
      languageService: { getSemanticDiagnostics: () => [], getProgram: () => program },
      project: { getCurrentDirectory: () => project, projectService: { logger: { info: () => {}, loggingEnabled: () => false, startGroup: () => {}, endGroup: () => {} } } },
    } as never);
    const published = service.getSemanticDiagnostics(appFile);
    const lsp = published.find((item) => messageOf(item).includes('NEO_MISSING_PROVIDER'));
    const cliError = errorOf(jsonReport(), 'NEO_MISSING_PROVIDER');
    const cliText = runCli([]).stderr;

    expect(lsp).toBeDefined();
    if (!lsp || lsp.start === undefined) return;
    const where = sourceFile.getLineAndCharacterOfPosition(lsp.start);
    expect({ line: where.line + 1, column: where.character + 1 }).toEqual({ line: cliError.line, column: cliError.column });
    const related = (lsp.relatedInformation ?? []).map((item) => messageOf(item));
    expect(related).toContain('Dependency chain: Needy -> Absent');
    expect(related).toContain(`Fix: ${cliError.hint}`);
    expect(cliText).toContain(`Fix: ${cliError.hint}`);
  });
});

// #107: what the guides say about the CLI is what the built CLI does.
describe('G07 the CLI guides against the built CLI', () => {
  let guideScratch = '';

  const GUIDE_TSCONFIG = JSON.stringify({
    compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', strict: true, noEmit: true, skipLibCheck: true },
    include: ['src/**/*.ts'],
  });
  // The declarations the guide's example leaves out. The import is not installed: the analysis reads the call names.
  const GUIDE_PREAMBLE = `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
interface ILogger { log(message: string): void }
class ConsoleLogger implements ILogger { log(): void {} }
class FileLogger implements ILogger { log(): void {} }
`;

  function guideText(page: string): string {
    return readFileSync(path.join(repoRoot, 'docs/guide', page), 'utf8');
  }

  /** A page of the site, from its path under `docs/`: `tools/graph.md`, `api/cli.md`. */
  function docsText(page: string): string {
    return readFileSync(path.join(repoRoot, 'docs', page), 'utf8');
  }

  function fenced(markdown: string): string[] {
    return [...markdown.matchAll(/```[^\n]*\n([\s\S]*?)```/g)].map((match) => match[1] ?? '');
  }

  /** The text of `markdown` from `heading` to the next heading of the same or a higher level. */
  function sectionOf(markdown: string, heading: string): string {
    const start = markdown.indexOf(`${heading}\n`);
    expect(start, `missing ${heading}`).toBeGreaterThanOrEqual(0);
    const level = /^#+/.exec(heading)?.[0] ?? '#';
    const rest = markdown.slice(start + heading.length);
    const next = rest.search(new RegExp(`\\n#{1,${level.length}} `));
    return next === -1 ? rest : rest.slice(0, next);
  }

  function guideProject(name: string, source: string): string {
    const dir = path.join(guideScratch, name);
    mkdirSync(path.join(dir, 'src'), { recursive: true });
    writeFileSync(path.join(dir, 'tsconfig.json'), GUIDE_TSCONFIG);
    writeFileSync(path.join(dir, 'src/app.ts'), source);
    return dir;
  }

  function runIn(dir: string, args: string[]): { status: number | null; stdout: string; stderr: string } {
    const result = spawnSync(process.execPath, [cli, ...args], { cwd: dir, encoding: 'utf8' });
    return { status: result.status, stdout: result.stdout, stderr: result.stderr };
  }

  beforeAll(() => {
    guideScratch = mkdtempSync(path.join(tmpdir(), 'g07-cli-guides-'));
  });

  afterAll(() => {
    rmSync(guideScratch, { recursive: true, force: true });
  });

  it('G07-P5 the graph page loads the scripts the graph page states', () => {
    const out = path.join(guideScratch, 'graph.html');
    const dir = guideProject('graph', `${GUIDE_PREAMBLE}export const app = defineBuilderConfig({ injections: [{ token: useInterface<ILogger>(), provider: ConsoleLogger }, { token: FileLogger }] });\n`);
    const run = runIn(dir, ['--graph', out]);

    expect(run.status, run.stderr).toBe(0);
    const page = readFileSync(out, 'utf8');

    expect([...page.matchAll(/<script\b[^>]*\ssrc=/gi)]).toHaveLength(0);
    expect(page).toMatch(/cytoscape/i);
    const text = docsText('tools/graph.md');
    expect(text).toContain('Cytoscape');
    expect(text).toContain('The page loads no external script.');
  }, 20_000);

  it('G07-P6 the duplicate message quoted in the parent containers guide is what the CLI prints', () => {
    const guide = guideText('parent-container.md');
    const blocks = fenced(guide);
    const problem = blocks.find((block) => block.includes('// Duplicate!')) ?? '';
    const solution = blocks.find((block) => block.includes('scoped: true  // ✅')) ?? '';
    const quoted = (fenced(sectionOf(guide, '## Error Messages'))[0] ?? '').trim();
    const inline = /\/\/ Error: (.*)/.exec(problem)?.[1] ?? '';
    // The solution block redeclares `child` only: it runs after the parent of the problem block.
    const parent = problem.slice(0, problem.indexOf('// ❌'));

    const duplicate = runIn(guideProject('duplicate', `${GUIDE_PREAMBLE}${problem}`), ['--json']);
    const report = JSON.parse(duplicate.stdout) as JsonReport;
    const scoped = runIn(guideProject('scoped', `${GUIDE_PREAMBLE}${parent}${solution}`), []);

    expect(duplicate.status).toBe(1);
    expect(report.errors.map((item) => item.code)).toEqual(['NEO_DUPLICATE_PROVIDER']);
    expect(quoted).toBe(report.errors[0]?.message);
    expect(inline).toBe(report.errors[0]?.message);
    expect(scoped.status, scoped.stderr).toBe(0);
    expect(scoped.stdout).toContain('Validation passed');
  }, 20_000);

  it('G07-P8 a parameter, a property and a field receiver print the createScope fix', () => {
    const header = `import { defineBuilderConfig, type Container } from '@djodjonx/neosyringe';
class Repo {}
export const app = defineBuilderConfig({ injections: [{ token: Repo }] });
`;
    const receivers: Record<string, string> = {
      parameter: 'export const fromParameter = (box: Container) => box.resolve(Repo);\n',
      property: 'export const fromProperty = (holder: { box: Container }) => holder.box.resolve(Repo);\n',
      field: 'export class Holder { constructor(private readonly box: Container) {} get() { return this.box.resolve(Repo); } }\n',
    };
    for (const [kind, line] of Object.entries(receivers)) {
      // `Container` must resolve to the real type: the receiver rule reads the type of the receiver.
      const dir = guideProject(`receiver-${kind}`, `${header}${line}`);
      writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify({
        compilerOptions: {
          target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', strict: true, noEmit: true, skipLibCheck: true,
          paths: { '@djodjonx/neosyringe': [path.join(repoRoot, 'packages/neosyringe')] },
        },
        include: ['src/**/*.ts'],
      }));
      const run = runIn(dir, []);
      const fix = /^Fix: (.*)$/m.exec(run.stderr)?.[1] ?? '';

      expect(run.status, `${kind}: ${run.stderr}`).toBe(1);
      expect(run.stderr, kind).toContain('NEO_UNKNOWN_CONTAINER');
      expect(fix, kind).toContain('createScope()');
      expect(fix, kind).toContain('pass the resolved service');
    }
  }, 20_000);

  it('G07-P7 every flag of --help is in the Options of the CLI reference', () => {
    const help = runIn(guideScratch, ['--help']);
    const options = help.stdout.slice(help.stdout.indexOf('Options:'), help.stdout.indexOf('Commands:'));
    const flags = [...new Set([...options.matchAll(/(?<![\w-])--[a-z][\w-]*/g)].map((match) => match[0]))];
    const listed = sectionOf(docsText('api/cli.md'), '## Options');

    expect(help.status).toBe(0);
    expect(flags.length).toBeGreaterThanOrEqual(11);
    expect(flags.filter((flag) => !new RegExp(`(?<![\\w-])${flag}(?![\\w-])`).test(listed))).toEqual([]);
    // One `###` for each group of flags, each with a body.
    const groups = listed.split(/^### /m).slice(1);
    expect(groups.length).toBeGreaterThanOrEqual(3);
    expect(groups.filter((group) => group.split('\n').slice(1).join('').trim() === '')).toEqual([]);
  });

  // The project the samples of the CLI reference come from. `container.ts` is at its root, as the samples name it.
  const SAMPLE_BROKEN = `import { defineBuilderConfig } from '@djodjonx/neosyringe';
interface ILogger { log(message: string): void }
class UserService { constructor(logger: ILogger) {} }
export const app = defineBuilderConfig({ name: 'App', injections: [{ token: UserService }] });
`;
  // The same project with the provider the error asks for.
  const SAMPLE_VALID = `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
interface ILogger { log(message: string): void }
class ConsoleLogger implements ILogger { log(): void {} }
class UserService { constructor(logger: ILogger) {} }
export const app = defineBuilderConfig({ name: 'App', injections: [{ token: useInterface<ILogger>(), provider: ConsoleLogger }, { token: UserService }] });
`;

  function sampleProject(name: string, source: string): string {
    const dir = path.join(guideScratch, name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify({ ...JSON.parse(GUIDE_TSCONFIG) as object, include: ['*.ts'] }));
    writeFileSync(path.join(dir, 'container.ts'), source);
    return dir;
  }

  /** The first `language` block under `heading` of the CLI reference. */
  function sampleOf(heading: string, language: string): string {
    const block = new RegExp(`\`\`\`${language}\\n([\\s\\S]*?)\`\`\``).exec(sectionOf(docsText('api/cli.md'), heading))?.[1];
    expect(block, `a ${language} block under ${heading}`).toBeDefined();
    return (block ?? '').trimEnd();
  }

  /** What a run prints, as the page shows it: stdout then stderr, and the path of the tsconfig replaced. */
  function transcriptOf(run: { stdout: string; stderr: string }): string {
    return `${run.stdout}${run.stderr}`.trimEnd().replace(/^Analyzing project: .*$/m, 'Analyzing project: /path/to/tsconfig.json');
  }

  function membersOf(name: string): string[] {
    const file = path.join(repoRoot, 'packages/cli/src/report.ts');
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.ES2022, true);
    const declared = source.statements.find((node): node is ts.InterfaceDeclaration => ts.isInterfaceDeclaration(node) && node.name.text === name);
    return (declared?.members ?? []).map((member) => member.name?.getText(source) ?? '');
  }

  it('G07-P9 the success and error samples of the CLI reference are what the CLI prints', () => {
    const success = runIn(sampleProject('sample-success', SAMPLE_VALID), []);
    const failure = runIn(sampleProject('sample-errors', SAMPLE_BROKEN), []);

    expect(success.status, success.stderr).toBe(0);
    expect(failure.status, failure.stderr).toBe(1);
    expect(sampleOf('### Success', 'text').split('\n')).toEqual(transcriptOf(success).split('\n'));
    expect(sampleOf('### Errors found', 'text').split('\n')).toEqual(transcriptOf(failure).split('\n'));
  }, 20_000);

  it('G07-P10 the JSON sample of the CLI reference is the report with every field', () => {
    const run = runIn(sampleProject('sample-json', SAMPLE_BROKEN), ['--json']);
    const printed = JSON.parse(run.stdout) as JsonReport;
    const sample = JSON.parse(sampleOf('## JSON schema', 'json')) as JsonReport;
    const section = sectionOf(docsText('api/cli.md'), '## JSON schema');
    const fields = membersOf('JsonReportError');

    expect(run.status, run.stderr).toBe(1);
    expect(sample).toEqual(printed);
    expect(fields.length).toBeGreaterThanOrEqual(13);
    expect(Object.keys(sample.errors[0] ?? {}).sort()).toEqual(fields.sort());
    expect(section).toContain('`containerName` is there only when the container has a name');
    expect(section.split('\n').find((line) => line.includes('suppresses')) ?? '').toContain('`Analysed');
  }, 20_000);
});
