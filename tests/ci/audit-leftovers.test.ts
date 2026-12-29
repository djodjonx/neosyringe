// #596: the dead code and the stale notes an audit found. The names and the pages of that list only: this is no
// unused-code tool.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (file: string): string => readFileSync(path.join(root, file), 'utf8');
const exists = (file: string): boolean => existsSync(path.join(root, file));

function filesUnder(folder: string, extension: string): string[] {
  return readdirSync(path.join(root, folder), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(extension))
    .map((entry) => path.relative(root, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
    .sort();
}

const parsed = (file: string): ts.SourceFile => ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true);

const CORE = 'packages/core/src';
let coreSources: ts.SourceFile[] | undefined;

/** The files of core that declare a function or a method `name`, and the files that call it. */
function usesOf(name: string): { declared: string[]; called: string[] } {
  coreSources ??= filesUnder(CORE, '.ts').map(parsed);
  const declared: string[] = [];
  const called: string[] = [];
  for (const source of coreSources) {
    const visit = (node: ts.Node): void => {
      if ((ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node) || ts.isVariableDeclaration(node))
        && node.name?.getText(source) === name) declared.push(source.fileName);
      if (ts.isCallExpression(node)) {
        const callee = ts.isPropertyAccessExpression(node.expression) ? node.expression.name : node.expression;
        if (callee.getText(source) === name) called.push(source.fileName);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return { declared: [...new Set(declared)], called: [...new Set(called)] };
}

/** The comments written above a member of an interface of `file`. */
function commentsAbove(file: string, name: string, member: string): string {
  const source = parsed(file);
  const declaration = source.statements.find((statement): statement is ts.InterfaceDeclaration =>
    ts.isInterfaceDeclaration(statement) && statement.name.text === name);
  const found = declaration?.members.find((entry) => entry.name?.getText(source) === member);
  if (found === undefined) throw new Error(`${file} declares no ${name}.${member}`);
  return (ts.getLeadingCommentRanges(source.text, found.pos) ?? [])
    .map((range) => source.text.slice(range.pos, range.end))
    .join('\n');
}

describe('the leftovers of the audit', () => {
  it('no function of the audit list is left without a caller in core', () => {
    const listed = ['hasAsyncDisposables', 'containerIROf', 'assertLocalReferences', 'diagnosticIROf'];
    // A call from the declaring file alone does not count: the whole file of the IR called itself.
    const orphans = listed.filter((name) => {
      const { declared, called } = usesOf(name);
      return declared.length > 0 && called.every((file) => declared.includes(file));
    });
    expect(orphans).toEqual([]);
    expect(exists(`${CORE}/analyzer/ir.ts`), 'analyzer/ir.ts').toBe(false);
  });

  it('the async factory rule is written once', () => {
    const { declared, called } = usesOf('hasAsyncFactories');
    expect(declared).toEqual([`${CORE}/model/asyncFactories.ts`]);
    expect(called).toEqual([`${CORE}/analyzer/resolvers/ParentContainerResolver.ts`, `${CORE}/generator/Generator.ts`]);
  });

  it('the source file comment sits on sourceFileName', () => {
    const graph = `${CORE}/model/graph.ts`;
    const comment = 'the source file this graph was extracted from';
    expect(commentsAbove(graph, 'DependencyGraph', 'sourceFileName')).toContain(comment);
    expect(commentsAbove(graph, 'DependencyGraph', 'otherSpellings')).not.toContain(comment);
  });

  it('the unmaintained debugging page is gone', () => {
    expect(exists('packages/lsp/DEBUGGING.md')).toBe(false);
  });

  it('the release guide gives the TypeScript range of the packages', () => {
    const ranges = ['core', 'cli', 'lsp', 'unplugin'].map((name) => {
      const manifest = JSON.parse(read(`packages/${name}/package.json`)) as { peerDependencies?: { typescript?: string } };
      return manifest.peerDependencies?.typescript;
    });
    const [range] = ranges;
    expect(range, 'the peer of core').toBeDefined();
    expect(ranges, 'the four packages declare one range').toEqual([range, range, range, range]);
    const bullets = read('RELEASE.md').split('\n').filter((line) => line.startsWith('- Le pair `typescript`'));
    expect(bullets).toHaveLength(1);
    expect(bullets[0]).toContain(`\`${range}\``);
    expect(bullets[0], 'no line number, it goes stale').not.toMatch(/:\d+/);
  });

  it('the reference and guide pages use no internal words', () => {
    const pages = [...filesUnder('docs/api', '.md'), ...filesUnder('docs/guide', '.md')];
    expect(pages.length, 'pages read').toBeGreaterThan(20);
    const words = /reference emitter|both emitters|at this revision|the plan for the next major/gi;
    const offenders = pages.flatMap((page) =>
      [...read(page).replace(/\s+/g, ' ').matchAll(words)].map((match) => `${page}: ${match[0]}`));
    expect(offenders).toEqual([]);

    // The option the types page names belongs to the generator of core: a user of the plugin cannot set it.
    const bullets = read('docs/api/types.md').split('\n').filter((line) => line.includes("`emitter: 'reference'`"));
    expect(bullets).toHaveLength(1);
    expect(bullets[0]).toContain("`emitter: 'reference'` is set on the `Generator` of `@djodjonx/neosyringe-core/generator` only");
    expect(bullets[0]).toContain('A plugin build always gives the `minimal` profile its smaller surface');
  });
});
