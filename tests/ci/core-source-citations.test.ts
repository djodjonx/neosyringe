// A citation of the four split files of core by line goes stale at each edit. A citation names a file and a declaration.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function read(file: string): string {
  return readFileSync(path.join(root, file), 'utf8');
}

function filesUnder(folder: string): string[] {
  return readdirSync(path.join(root, folder), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(root, path.join(entry.parentPath, entry.name)))
    .sort();
}

const SPLIT = new Set(['LifecycleEmitter.ts', 'Generator.ts', 'InjectionParser.ts', 'ConfigCollector.ts']);

const DOCUMENTS = filesUnder('contributing/release');

const COMMENTED = [
  'tests/ci/t07-install-examples.test.ts',
  'tests/e2e/generated-code.test.ts',
  'tests/e2e/t21-closed-bundle.test.ts',
  'tests/bench/runtime-cost.mjs',
  'scripts/measure-chunk-split.mjs',
  'packages/core/src/generator/FactoryEmitter.ts',
  ...filesUnder('packages/core/tests/generator'),
];

// A file is parsed once for each view. The comment view is keyed by the text too: planted sources share one name.
const commentViews = new Map<string, string>();
const declarations = new Map<string, ReadonlySet<string>>();

/** The text of a source file with all but its comments blanked: offsets and line numbers stay. */
function commentsOnly(file: string, text: string): string {
  const key = `${file}\0${text}`;
  const known = commentViews.get(key);
  if (known !== undefined) return known;
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const kept = text.replace(/[^\n]/g, ' ').split('');
  const keep = (ranges: readonly ts.CommentRange[] | undefined): void => {
    for (const { pos, end } of ranges ?? []) {
      for (let at = pos; at < end; at++) kept[at] = text.charAt(at);
    }
  };
  const visit = (node: ts.Node): void => {
    keep(ts.getLeadingCommentRanges(text, node.pos));
    keep(ts.getTrailingCommentRanges(text, node.end));
    for (const child of node.getChildren(source)) visit(child);
  };
  visit(source);
  const view = kept.join('');
  commentViews.set(key, view);
  return view;
}

// In order of preference: a named citation, a file path with the line glued to it, a line written alone.
const NAMED = String.raw`(?<named>packages/core/src/[\w./-]+?\.ts)\x60?[ \t]*\([ \t]*(?<names>\x60[^\x60\n]*\x60(?:[ \t]*,[ \t]*\x60[^\x60\n]*\x60)*)[ \t]*\)`;
const FILE = String.raw`(?<file>[\w./-]*\.(?:ts|tsx|mts|cts|js|mjs|cjs|json|md|yml|yaml|sh)(?![\w-]))(?<glued>:\d+(?:[-–]\d+)?)?`;
const LONE = String.raw`(?<![\w./\\-])(?<lone>:\d+(?:[-–]\d+)?)(?!\w)`;
const CITATION = new RegExp(`${NAMED}|${FILE}|${LONE}`, 'g');

/** Each line citation of a split file, as `file:line citation`. A lone line belongs to the last file path before it. */
function lineCitations(file: string, text: string): string[] {
  const found: string[] = [];
  let last: { path: string; named: boolean } | undefined;
  for (const match of text.matchAll(CITATION)) {
    const { named, file: cited, glued, lone } = match.groups as Record<string, string | undefined>;
    const at = `${file}:${text.slice(0, match.index).split('\n').length}`;
    if (named !== undefined) {
      last = { path: named, named: true };
    } else if (cited !== undefined) {
      last = { path: cited, named: false };
      if (glued !== undefined && SPLIT.has(path.basename(cited))) found.push(`${at} ${cited}${glued}`);
    } else if (lone !== undefined && last !== undefined && (last.named || SPLIT.has(path.basename(last.path)))) {
      found.push(`${at} ${lone} after ${last.path}`);
    }
  }
  return found;
}

/** The names a file declares, read from its syntax tree: an import, a call, a comment or a template text declares none. */
function declaredNames(file: string): ReadonlySet<string> {
  const known = declarations.get(file);
  if (known !== undefined) return known;
  const source = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true);
  const names = new Set<string>();
  const declares = (node: ts.Node): node is ts.NamedDeclaration =>
    ts.isFunctionDeclaration(node) ||
    ts.isFunctionExpression(node) ||
    ts.isClassDeclaration(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isMethodSignature(node) ||
    ts.isPropertyDeclaration(node) ||
    ts.isPropertySignature(node) ||
    ts.isPropertyAssignment(node) ||
    ts.isGetAccessorDeclaration(node) ||
    ts.isSetAccessorDeclaration(node) ||
    ts.isTypeAliasDeclaration(node) ||
    ts.isInterfaceDeclaration(node) ||
    (ts.isParameter(node) && ts.isParameterPropertyDeclaration(node, node.parent)) ||
    (ts.isVariableDeclaration(node) && (ts.getCombinedNodeFlags(node) & ts.NodeFlags.Const) !== 0);
  const visit = (node: ts.Node): void => {
    if (declares(node) && node.name !== undefined && ts.isIdentifier(node.name)) names.add(node.name.text);
    node.forEachChild(visit);
  };
  visit(source);
  declarations.set(file, names);
  return names;
}

interface Named {
  readonly count: number;
  readonly broken: string[];
}

/** The named citations of a text: how many, and those whose file or declaration does not exist. */
function namedCitations(file: string, text: string): Named {
  const broken: string[] = [];
  let count = 0;
  for (const match of text.matchAll(CITATION)) {
    const { named, names } = match.groups as Record<string, string | undefined>;
    if (named === undefined || names === undefined) continue;
    count++;
    const at = `${file}:${text.slice(0, match.index).split('\n').length} ${named}`;
    if (!existsSync(path.join(root, named))) {
      broken.push(`${at}: no such file`);
      continue;
    }
    const declared = declaredNames(named);
    for (const [, name = ''] of names.matchAll(/\x60([^\x60]*)\x60/g)) {
      if (!declared.has(name)) broken.push(`${at}: no declaration of \`${name}\``);
    }
  }
  return { count, broken };
}

// Planted texts are put together here, so a search for line citations does not find them in this file.
const cite = (file: string, line: string): string => `${file}:${line}`;
const lone = (line: string): string => `:${line}`;

const PLANTED: ReadonlyArray<{ readonly label: string; readonly text: string; readonly reported: string[] }> = [
  {
    label: 'a pair with a comma',
    text: `(\`${cite('packages/core/src/generator/Generator.ts', '12-14')}\`, \`${lone('20')}\`)`,
    reported: [
      `planted:1 ${cite('packages/core/src/generator/Generator.ts', '12-14')}`,
      `planted:1 ${lone('20')} after packages/core/src/generator/Generator.ts`,
    ],
  },
  {
    label: 'a pair with "and"',
    text: `\`${cite('ConfigCollector.ts', '3')}\` and \`${lone('4')}\``,
    reported: [`planted:1 ${cite('ConfigCollector.ts', '3')}`, `planted:1 ${lone('4')} after ConfigCollector.ts`],
  },
  {
    label: 'a pair with "to" over two lines',
    text: `(${cite('LifecycleEmitter.ts', '7')}\nto \`${lone('9')}\`)`,
    reported: [`planted:1 ${cite('LifecycleEmitter.ts', '7')}`, `planted:2 ${lone('9')} after LifecycleEmitter.ts`],
  },
  {
    label: 'a lone line left after a named citation',
    text: `\`packages/core/src/generator/Generator.ts\` (\`Generator\`) and \`${lone('418')}\``,
    reported: [`planted:1 ${lone('418')} after packages/core/src/generator/Generator.ts`],
  },
  {
    label: 'a lone line after the path of a split file with no line',
    text: `InjectionParser.ts reads it at ${lone('5')}`,
    reported: [`planted:1 ${lone('5')} after InjectionParser.ts`],
  },
  {
    label: "a lone line after another file's line",
    text: `${cite('Generator.ts', '1')} then scripts/ci/consumer-dist.mjs:3 and \`${lone('357-364')}\``,
    reported: [`planted:1 ${cite('Generator.ts', '1')}`],
  },
];

describe('citations of the source of core', () => {
  it('no release document cites a split core file by line', () => {
    for (const { label, text, reported } of PLANTED) {
      expect(lineCitations('planted', text), label).toEqual(reported);
    }
    expect(DOCUMENTS).toContain('contributing/release/qualification-ledger.json');
    expect(DOCUMENTS.flatMap((file) => lineCitations(file, read(file)))).toEqual([]);
  });

  it('every named source citation points at a file that declares the name', () => {
    const file = 'packages/core/src/generator/disposalEmitter.ts';
    const caller = 'packages/core/src/generator/Generator.ts';
    const missing = 'packages/core/src/generator/noSuchFile.ts';
    for (const [form, quote] of [['bare', ''], ['backquoted', '`']] as const) {
      const planted = (target: string, names: string): Named =>
        namedCitations('planted', `(${quote}${target}${quote} (${names}))`);
      expect(planted(file, '`generateOverrideMethods`'), `${form}, good`).toEqual({ count: 1, broken: [] });
      expect(planted(missing, '`generateOverrideMethods`').broken, `${form}, missing file`).toEqual([
        `planted:1 ${missing}: no such file`,
      ]);
      expect(planted(file, '`generateOverrideMethods`, `noSuchName`').broken, `${form}, missing name`).toEqual([
        `planted:1 ${file}: no declaration of \`noSuchName\``,
      ]);
      // Generator.ts imports and calls it, and does not declare it.
      expect(planted(caller, '`generateOverrideMethods`').broken, `${form}, import only`).toEqual([
        `planted:1 ${caller}: no declaration of \`generateOverrideMethods\``,
      ]);
      expect(planted(file, '`a.b`').broken, `${form}, not one identifier`).toEqual([
        `planted:1 ${file}: no declaration of \`a.b\``,
      ]);
    }

    const documents = DOCUMENTS.map((name) => namedCitations(name, read(name)));
    const comments = COMMENTED.map((name) => namedCitations(name, commentsOnly(name, read(name))));
    expect([...documents, ...comments].flatMap((found) => found.broken)).toEqual([]);
    expect(documents.reduce((total, found) => total + found.count, 0)).toBeGreaterThan(0);
  });

  it('no scoped code comment cites a split core file by line', () => {
    for (const { label, text, reported } of PLANTED) {
      const source = `${text.split('\n').map((line) => `// ${line}`).join('\n')}\nexport const a = 1;\n`;
      expect(lineCitations('planted', commentsOnly('planted.ts', source)), label).toEqual(reported);
    }
    const glued = cite('Generator.ts', '1');
    const places = `const a = '${glued}'; // ${glued}\nfunction b() {\n  return a; /* ${glued} */\n  // ${glued}\n}\n`;
    expect(lineCitations('planted', commentsOnly('planted.ts', places))).toEqual(
      [1, 3, 4].map((line) => `planted:${line} ${glued}`),
    );
    expect(COMMENTED).toContain('packages/core/tests/generator/t17-direct-profiles.test.ts');
    expect(COMMENTED.flatMap((file) => lineCitations(file, commentsOnly(file, read(file))))).toEqual([]);
  });
});
