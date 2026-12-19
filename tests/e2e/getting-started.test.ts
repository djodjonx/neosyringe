import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildViteAt, buildWithVite, errorText, type BundlerBuild } from './helpers/bundler-builds';

// #105: the Getting Started files compile, build and run under the flags of the Vite TypeScript template, and the
// first-run blocks of the README and USAGE.md are these files. Needs a fresh `pnpm build`.
// Nothing here reads a clock.

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const exampleDir = path.join(repoRoot, 'examples/getting-started');
const guidePath = path.join(repoRoot, 'docs/guide/quick-start.md');
const installationPath = path.join(repoRoot, 'docs/guide/installation.md');
const viteConfigPath = path.join(repoRoot, 'examples/setup/vite/vite.config.ts');

// File and region of each Getting Started file, in the order the guide shows them.
const FILES = [
  ['services/logger.ts', 'logger'],
  ['services/user.service.ts', 'user-service'],
  ['container.ts', 'container'],
  ['main.ts', 'main'],
] as const;

// The flags of the Vite TypeScript template that the first-run code must pass.
const FLAGS = {
  verbatimModuleSyntax: true,
  erasableSyntaxOnly: true,
  noUnusedLocals: true,
  noUnusedParameters: true,
  strict: true,
  moduleResolution: 'bundler',
} as const;

// Pages that cannot include a file: their first-run blocks are pinned to the example files.
// docs/index.md is not one of them since #188 part 3: its home shows container.ts and main.ts only, from
// docs/.vitepress/theme/home/code.ts, and tests/ci/home-page.test.ts pins those two to the example files.
const PINNED_PAGES = ['README.md', 'packages/neosyringe/USAGE.md'] as const;

const scratch: string[] = [];

function scratchDir(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  scratch.push(dir);
  return dir;
}

function textOf(file: string): string {
  expect(existsSync(file), `missing ${path.relative(repoRoot, file)}`).toBe(true);
  return existsSync(file) ? readFileSync(file, 'utf8') : '';
}

/** The four files, by project-relative name. */
function exampleFiles(): Record<string, string> {
  const files: Record<string, string> = {};
  for (const [file] of FILES) files[file] = textOf(path.join(exampleDir, file));
  return files;
}

/** The lines between `// #region <name>` and `// #endregion <name>`: what a `<<<` include shows. */
function regionText(source: string, region: string): string {
  const lines = source.split('\n');
  const start = lines.indexOf(`// #region ${region}`);
  const end = lines.indexOf(`// #endregion ${region}`);
  expect(start, `no // #region ${region}`).toBeGreaterThanOrEqual(0);
  expect(end, `no // #endregion ${region}`).toBeGreaterThan(start);
  return `${lines.slice(start + 1, end).join('\n')}\n`;
}

/** Info string and body of every fenced block. */
function fences(markdown: string): { info: string; body: string }[] {
  return [...markdown.matchAll(/```([^\n]*)\n([\s\S]*?)```/g)].map((match) => ({ info: match[1] ?? '', body: match[2] ?? '' }));
}

function markdownFiles(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...markdownFiles(full));
    else if (entry.name.endsWith('.md')) found.push(full);
  }
  return found;
}

/** Writes the files and a tsconfig with the template flags, then runs tsc through scripts/ci/consumer-types.mjs. */
function typecheck(files: Record<string, string>): { status: number | null; output: string } {
  const dir = scratchDir('getting-started-types-');
  const syringe = path.join(repoRoot, 'packages/neosyringe').replace(/\\/g, '/');
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    writeFileSync(path.join(dir, name), text);
  }
  writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify({
    compilerOptions: {
      target: 'ES2022',
      module: 'ESNext',
      lib: ['ES2022', 'DOM'],
      noEmit: true,
      skipLibCheck: true,
      ...FLAGS,
      paths: { '@djodjonx/neosyringe': [syringe] },
    },
    files: Object.keys(files),
  }));
  const result = spawnSync(process.execPath, [path.join(repoRoot, 'scripts/ci/consumer-types.mjs'), dir], { cwd: repoRoot, encoding: 'utf8' });
  return { status: result.status, output: `${result.stdout}\n${result.stderr}` };
}

let built: Promise<BundlerBuild> | undefined;

/** One Vite build of the four files with the template flags, `main.ts` as the entry. */
function build(): Promise<BundlerBuild> {
  built ??= buildWithVite(exampleFiles(), { compilerOptions: { ...FLAGS }, entry: 'main.ts' });
  return built;
}

/** The error the plugin throws without a tsconfig, read from the classic binding, which holds the tsconfig resolver. */
function missingTsconfigMessage(): string {
  const source = textOf(path.join(repoRoot, 'packages/core/src/bindings/typescript-classic/project.ts'));
  const match = /`(\[NeoSyringe\] Could not find tsconfig\.json in )\$\{cwd\}(\. )\$\{hint \?\? '([^']+)'\}`/.exec(source);
  expect(match, 'the message of the tsconfig resolver (bindings/typescript-classic/project.ts) changed').not.toBeNull();
  return match ? `${match[1]}<project root>${match[2]}${match[3]}` : '';
}

/** The quote of that error on the installation page, `<project root>` included. */
function guideQuote(): string {
  const match = /\[NeoSyringe\] Could not find tsconfig\.json in <project root>\.[^`\n]*/.exec(textOf(installationPath));
  expect(match, 'the installation page does not quote the missing tsconfig error').not.toBeNull();
  return match?.[0] ?? '';
}

/** Names the package exports as a type only: an interface or a type alias. */
function packageTypeNames(): Set<string> {
  const entry = path.join(repoRoot, 'packages/neosyringe/src/index.ts');
  const program = ts.createProgram([entry], { noEmit: true, skipLibCheck: true, target: ts.ScriptTarget.ES2022 });
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(entry);
  const moduleSymbol = source ? checker.getSymbolAtLocation(source) : undefined;
  const names = new Set<string>();
  for (const symbol of moduleSymbol ? checker.getExportsOfModule(moduleSymbol) : []) {
    const target = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
    if (target.flags & ts.SymbolFlags.Type && !(target.flags & ts.SymbolFlags.Value)) names.add(symbol.getName());
  }
  return names;
}

describe('#105 Getting Started on the Vite template flags', () => {
  beforeAll(() => {
    expect(existsSync(path.join(repoRoot, 'packages/unplugin/dist/index.cjs')), 'run pnpm build').toBe(true);
  });

  afterAll(() => {
    for (const dir of scratch) rmSync(dir, { recursive: true, force: true });
    scratch.length = 0;
  });

  it('the Getting Started files typecheck under the template flags and build with Vite', async () => {
    const result = typecheck(exampleFiles());
    expect(result.status, result.output).toBe(0);

    // The plugin call of the build is the one of the Vite config that Quick start includes.
    expect(textOf(guidePath)).toContain('<<< @/../examples/setup/vite/vite.config.ts');
    expect(textOf(viteConfigPath)).toContain('plugins: [neoSyringePlugin.vite()]');

    const { code } = await build();
    expect(code.length).toBeGreaterThan(0);
  }, 120_000);

  it('the built bundle prints the created user', async () => {
    const { code } = await build();
    const dir = scratchDir('getting-started-run-');
    writeFileSync(path.join(dir, 'app.cjs'), code);
    const run = spawnSync(process.execPath, [path.join(dir, 'app.cjs')], { cwd: dir, encoding: 'utf8' });

    expect(run.status, run.stderr).toBe(0);
    expect(run.stdout).toContain('[LOG] Creating user: John Doe');
    expect(run.stdout).toContain("name: 'John Doe'");
  }, 120_000);

  it.each(PINNED_PAGES)('%s first-run blocks equal the example files', (page) => {
    const blocks = fences(textOf(path.join(repoRoot, page))).map((fence) => fence.body);
    const files = exampleFiles();
    for (const [file, region] of FILES) {
      const expected = regionText(files[file] ?? '', region);
      const block = blocks.find((body) => body.startsWith(`// ${file}\n`));
      expect(block, `${page}: no block starts with // ${file}`).toBeDefined();
      expect(block, `${page}: the ${file} block differs from examples/getting-started/${file}`).toBe(expected);
    }
  });

  it('no guide page imports an interface or a type alias with a plain named import', () => {
    const pages = [
      ...markdownFiles(path.join(repoRoot, 'docs/guide')),
      ...markdownFiles(path.join(repoRoot, 'docs/tools')),
      ...markdownFiles(path.join(repoRoot, 'docs/recipes')),
      path.join(repoRoot, 'README.md'),
      path.join(repoRoot, 'packages/neosyringe/USAGE.md'),
    ];
    const sources = pages.map((page) => ({
      page: path.relative(repoRoot, page).split(path.sep).join('/'),
      blocks: fences(textOf(page))
        .filter((fence) => /^(ts|typescript)\b/.test(fence.info))
        .map((fence, index) => ts.createSourceFile(`block-${index}.ts`, fence.body, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)),
    }));
    // A name declared as an interface or a type alias in a block: what a relative import of the guides refers to.
    const declaredTypes = new Set<string>();
    for (const { blocks } of sources) {
      for (const block of blocks) {
        for (const statement of block.statements) {
          if (ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement)) declaredTypes.add(statement.name.text);
        }
      }
    }
    const packageTypes = packageTypeNames();
    expect(packageTypes.has('Container'), 'packageTypeNames reads no type export').toBe(true);

    const offenders: string[] = [];
    for (const { page, blocks } of sources) {
      for (const block of blocks) {
        for (const statement of block.statements) {
          if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
          const clause = statement.importClause;
          if (!clause || clause.isTypeOnly || !clause.namedBindings || !ts.isNamedImports(clause.namedBindings)) continue;
          const from = statement.moduleSpecifier.text;
          const types = from === '@djodjonx/neosyringe' ? packageTypes : from.startsWith('.') ? declaredTypes : undefined;
          for (const element of clause.namedBindings.elements) {
            const name = (element.propertyName ?? element.name).text;
            if (!element.isTypeOnly && types?.has(name)) offenders.push(`${page}: ${name} from '${from}'`);
          }
        }
      }
    }

    expect(offenders).toEqual([]);
  });

  it('the installation page says a tsconfig.json is required before the first toolchain link', () => {
    const page = textOf(installationPath);
    const quote = missingTsconfigMessage();
    const at = page.indexOf(quote);
    const link = page.indexOf('](/guide/setup/');

    expect(at, `the page does not quote: ${quote}`).toBeGreaterThanOrEqual(0);
    expect(link, 'the page links no toolchain page').toBeGreaterThanOrEqual(0);
    expect(link).toBeGreaterThan(at);
  });

  it('the old plain import fails with TS1484', () => {
    const files = exampleFiles();
    const container = files['container.ts'] ?? '';
    const old = container.replace('import { type ILogger, ConsoleLogger }', 'import { ILogger, ConsoleLogger }');
    expect(old, 'container.ts does not import { type ILogger, ConsoleLogger }').not.toBe(container);

    const result = typecheck({ ...files, 'container.ts': old });
    expect(result.status).not.toBe(0);
    expect(result.output).toContain('TS1484');
  }, 120_000);

  it('the old plain import fails the Vite build under the template flags', async () => {
    const files = exampleFiles();
    const container = files['container.ts'] ?? '';
    const old = container.replace('import { type ILogger, ConsoleLogger }', 'import { ILogger, ConsoleLogger }');
    expect(old, 'container.ts does not import { type ILogger, ConsoleLogger }').not.toBe(container);

    let failure: unknown;
    try {
      await buildWithVite({ ...files, 'container.ts': old }, { compilerOptions: { ...FLAGS }, entry: 'main.ts' });
    } catch (error) {
      failure = error;
    }
    expect(failure, 'the build passed with a plain import of ILogger').toBeDefined();
    expect(errorText(failure)).toMatch(/"ILogger" is not exported/);
  }, 120_000);

  it('a project without tsconfig.json fails with the quoted message', async () => {
    const dir = scratchDir('getting-started-no-tsconfig-');
    expect(ts.findConfigFile(dir, ts.sys.fileExists, 'tsconfig.json'), `a tsconfig.json above ${dir}`).toBeUndefined();
    for (const [file, text] of Object.entries(exampleFiles())) {
      mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      writeFileSync(path.join(dir, file), text);
    }
    const quote = guideQuote();
    const expected = new RegExp(quote.split('<project root>').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.+'));

    let failure: unknown;
    try {
      await buildViteAt({ dir, root: dir, cwd: dir, entry: 'main.ts' });
    } catch (error) {
      failure = error;
    }
    expect(failure, 'the build passed without a tsconfig.json').toBeDefined();
    expect(errorText(failure)).toMatch(expected);
  }, 120_000);
});
