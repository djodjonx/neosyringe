import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SUPPORTED_TYPESCRIPT } from '../../packages/core/src/typescriptSupport';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function read(file: string): string {
  return readFileSync(path.join(root, file), 'utf8');
}

function peerTypeScript(file: string): string {
  const json = JSON.parse(read(file)) as { peerDependencies?: { typescript?: string } };
  return json.peerDependencies?.typescript ?? '';
}

/** `~5.9.3 || ~6.0.3 || ~7.1.2` becomes the shields label `TypeScript-5.9%20%7C%206.0%20%7C%207.1-blue`. */
function badgeFor(range: string): string {
  const parts = range.split('||').map((part) => part.trim().replace(/^[^\d]*/, '').split('.').slice(0, 2).join('.'));
  return `TypeScript-${parts.join('%20%7C%20')}-blue`;
}

const INSTALL_COMMAND = /\b(?:npm install|npm i|pnpm add|yarn add|bun add)\b[^\n]*@djodjonx\/neosyringe/;
const STATUS_PAGE = 'https://github.com/djodjonx/neosyringe/blob/main/contributing/release/typescript-7.md';

/** The part of `SUPPORTED_TYPESCRIPT` for TypeScript 6 (`~6.0.3`): the TypeScript 6 install is derived from it. */
function typescriptSixPart(range: string): string {
  return range.split('||').map((part) => part.trim()).find((part) => /^[^\d]*6\./.test(part)) ?? '';
}

/**
 * Problems of one README: between its install heading and its first NeoSyringe install command, the text must hold
 * the supported range and the TypeScript 6 install. The `typescript@` command is not a NeoSyringe install command.
 */
function checkReadmeRange(file: string, text: string, heading: string): string[] {
  const lines = text.split('\n');
  const start = lines.findIndex((line) => line.trim() === heading);
  if (start === -1) return [`${file}: heading "${heading}" is missing`];
  const after = lines.slice(start + 1);
  const end = after.findIndex((line) => INSTALL_COMMAND.test(line));
  if (end === -1) return [`${file}: no NeoSyringe install command after "${heading}"`];
  const before = after.slice(0, end).join('\n');
  const problems: string[] = [];
  if (!before.includes(`\`${SUPPORTED_TYPESCRIPT}\``)) {
    problems.push(`${file}: the range \`${SUPPORTED_TYPESCRIPT}\` is not between "${heading}" and the first NeoSyringe install command`);
  }
  const install = `npm install -D typescript@${typescriptSixPart(SUPPORTED_TYPESCRIPT)}`;
  if (!before.includes(install)) {
    problems.push(`${file}: "${install}" is not between "${heading}" and the first NeoSyringe install command`);
  }
  return problems;
}

const TSC_PAGE = 'docs/guide/setup/tsc.md';
/** The install tabs of the tsc page, each with the TypeScript line it is named after. */
const TSC_TABS: [string, string][] = [['TypeScript 5.9', '5.9'], ['TypeScript 6', '6'], ['TypeScript 7.1', '7.1']];

/** The command lines of each tab of a page, comment lines left out. */
function tabCommands(page: string): Record<string, string[]> {
  const tabs: Record<string, string[]> = {};
  for (const [, title = '', body = ''] of page.matchAll(/^```bash \[(.+)\]\n([\s\S]*?)^```/gm)) {
    tabs[title] = body.split('\n').map((line) => line.trim()).filter((line) => line !== '' && !line.startsWith('#'));
  }
  return tabs;
}

/** Problems of the tsc page: each tab names `typescript` pinned exactly to the part of `SUPPORTED_TYPESCRIPT` of its line. */
function checkTscInstall(page: string): string[] {
  const tabs = tabCommands(page);
  const problems: string[] = [];
  for (const [tab, line] of TSC_TABS) {
    const commands = tabs[tab];
    if (commands === undefined) {
      problems.push(`${tab}: the tab is missing`);
      continue;
    }
    const part = SUPPORTED_TYPESCRIPT.split('||').map((each) => each.trim()).find((each) => each.replace(/^[^\d]*/, '').startsWith(`${line}.`));
    const expected = `typescript@${part}`;
    const named = commands.flatMap((command) => command.split(/\s+/)).filter((word) => word === 'typescript' || word.startsWith('typescript@'));
    if (named.length === 0) problems.push(`${tab}: no command installs ${expected}`);
    for (const word of named) if (word !== expected) problems.push(`${tab}: "${word}" is not "${expected}"`);
  }
  return problems;
}

const NOTICE = (range: string, ts6: string): string =>
  `Requires TypeScript \`${range}\`. Other TypeScript 7 versions are not supported ([status](${STATUS_PAGE})): on a TypeScript 7.0 template, run \`npm install -D typescript@${ts6}\` first.`;
const INSTALL_BLOCK = '```bash\nnpm install @djodjonx/neosyringe\n```';

describe('typescript range claims', () => {
  it('README badge, Getting Started note, four peer ranges and SUPPORTED_TYPESCRIPT name one range', () => {
    const range = SUPPORTED_TYPESCRIPT;
    const peers = [
      'packages/core/package.json',
      'packages/unplugin/package.json',
      'packages/cli/package.json',
      'packages/lsp/package.json',
    ].map(peerTypeScript);

    expect(range).toBe('~5.9.3 || ~6.0.3 || ~7.1.2');
    expect(badgeFor(range)).toBe('TypeScript-5.9%20%7C%206.0%20%7C%207.1-blue');
    expect(read('README.md')).toContain(badgeFor(range));
    expect(read('docs/guide/installation.md')).toContain(`typescript\` \`${range}\``);
    expect(read('docs/guide/installation.md')).toContain('NEO_TYPESCRIPT_UNSUPPORTED');
    // A pipe inside a table cell is written `\|`, or it splits the cell.
    expect(existsSync(path.join(root, 'docs/api/compatibility.md')) ? read('docs/api/compatibility.md') : '').toContain(`\`${range.replaceAll('|', '\\|')}\``);
    expect(peers).toEqual([range, range, range, range]);
  });

  it('7 pre-release docs', () => {
    const rule = 'pre-release of TypeScript 7 or later whose `x.y.z` is outside the range is not supported';
    const report = 'contributing/release/typescript-7.md';
    for (const file of ['docs/api/errors.md', 'docs/guide/installation.md', report]) expect(read(file), file).toContain(rule);
    expect(read('docs/guide/installation.md')).not.toContain('A pre-release only warns.');
    expect(read(report)).not.toContain('`7.1.0-beta` cannot be compared with the range');
  });

  it('the NEO_TYPESCRIPT_UNSUPPORTED row of the error reference names SUPPORTED_TYPESCRIPT', () => {
    const page = read('docs/api/errors.md');
    const from = page.search(/^## NEO_TYPESCRIPT_UNSUPPORTED\b/m);
    expect(from, 'an H2 for the code').toBeGreaterThanOrEqual(0);
    const entry = page.slice(from, page.indexOf('\n## ', from + 1));
    expect(entry).toContain(`is outside \`${SUPPORTED_TYPESCRIPT}\``);
  });

  it('Bun and Deno docs', () => {
    const page = read('docs/api/errors.md');
    const from = page.search(/^## NEO_TYPESCRIPT_UNSUPPORTED\b/m);
    const entry = page.slice(from, page.indexOf('\n## ', from + 1));
    for (const [name, version, command] of [
      ['Bun', '1.5.0', 'bun add -d "typescript@~6.0.3"'],
      ['Deno', '2.9.9', 'deno add -D "npm:typescript@~6.0.3"'],
    ]) {
      expect(entry).toContain(`NEO_TYPESCRIPT_UNSUPPORTED: NeoSyringe supports typescript ~5.9.3 || ~6.0.3 on ${name}; found 7.1.2 on ${name} ${version}. Install a supported version: ${command}.`);
      expect(read('docs/guide/installation.md')).toContain(command);
    }
    const guide = read('docs/guide/installation.md');
    expect(guide).toContain('On Bun and Deno, use `~5.9.3` or `~6.0.3`');
    for (const text of [entry, guide]) expect(text).toContain('`bunx neosyringe-check` runs on Node when Node is installed');
  });

  it('the ts-patch peer is >=3.0.0 <5.0.0 and the guide pairs ts-patch@3 with 5.9 and ts-patch@4 with 6', () => {
    const plugin = JSON.parse(read('packages/unplugin/package.json')) as { peerDependencies?: { 'ts-patch'?: string } };
    expect(plugin.peerDependencies?.['ts-patch']).toBe('>=3.0.0 <5.0.0');
    for (const page of ['README.md', 'docs/guide/setup/tsc.md']) {
      expect(read(page)).toContain('pnpm add -D ts-patch@3 @djodjonx/neosyringe-plugin');
      expect(read(page)).toContain('pnpm add -D ts-patch@4 @djodjonx/neosyringe-plugin');
    }
  });

  it('tsc setup page pairing', () => {
    const file = path.join(root, 'docs/guide/setup/tsc.md');
    const page = existsSync(file) ? readFileSync(file, 'utf8') : '';
    expect(page).toContain('pnpm add -D ts-patch@3 @djodjonx/neosyringe-plugin');
    expect(page).toContain('pnpm add -D ts-patch@4 @djodjonx/neosyringe-plugin');
    expect(page).toContain('Node 22.15');
  });

  it('each tsc install tab pins its TypeScript line, with the plugin and the CLI', () => {
    const library = 'pnpm add @djodjonx/neosyringe';
    const tools = '@djodjonx/neosyringe-plugin @djodjonx/neosyringe-cli';
    expect(tabCommands(read(TSC_PAGE))).toEqual({
      'TypeScript 5.9': [library, `pnpm add -D ts-patch@3 ${tools} typescript@~5.9.3`],
      'TypeScript 6': [library, `pnpm add -D ts-patch@4 ${tools} typescript@~6.0.3`],
      'TypeScript 7.1': [library, `pnpm add -D ${tools} typescript@~7.1.2`],
    });
  });

  it('the tsc install check refuses a bare, wrong, caret or absent TypeScript and a missing tab', () => {
    // The real page first, then the check itself on synthetic pages.
    expect(checkTscInstall(read(TSC_PAGE))).toEqual([]);

    const tab = (title: string, typescript: string): string => `\`\`\`bash [${title}]\npnpm add -D @djodjonx/neosyringe-cli ${typescript}\n\`\`\`\n`;
    const five = tab('TypeScript 5.9', 'typescript@~5.9.3');
    const six = tab('TypeScript 6', 'typescript@~6.0.3');
    const seven = tab('TypeScript 7.1', 'typescript@~7.1.2');
    expect(checkTscInstall(five + six + seven)).toEqual([]);

    const cases: [string, string, string][] = [
      ['bare', five + tab('TypeScript 6', 'typescript') + seven, 'TypeScript 6: "typescript" is not "typescript@~6.0.3"'],
      ['the part of another line', tab('TypeScript 5.9', 'typescript@~6.0.3') + six + seven, 'TypeScript 5.9: "typescript@~6.0.3" is not "typescript@~5.9.3"'],
      ['caret', five + tab('TypeScript 6', 'typescript@^6.0.3') + seven, 'TypeScript 6: "typescript@^6.0.3" is not "typescript@~6.0.3"'],
      ['no TypeScript', five + six + tab('TypeScript 7.1', ''), 'TypeScript 7.1: no command installs typescript@~7.1.2'],
      ['missing tab', five + six, 'TypeScript 7.1: the tab is missing'],
    ];
    for (const [label, text, problem] of cases) expect(checkTscInstall(text), label).toEqual([problem]);
  });

  it('the README tsc install lines match the three tabs', () => {
    const readme = Object.fromEntries(
      [...read('README.md').matchAll(/^(pnpm add -D .+?)\s+# (TypeScript [\d.]+)$/gm)].map((match) => [match[2], match[1]]),
    );
    const tabs = Object.fromEntries(
      Object.entries(tabCommands(read(TSC_PAGE))).map(([title, commands]) => [title, commands.find((command) => command.startsWith('pnpm add -D '))]),
    );
    expect(Object.keys(tabs)).toEqual(TSC_TABS.map(([title]) => title));
    expect(readme).toEqual(tabs);
  });

  it('the compatibility page lists each version of SUPPORTED_TYPESCRIPT under Tested with jobs distribution, typescript-6 and typescript-7-1', () => {
    const page = read('contributing/release/compatibility.md');
    const start = page.indexOf('## Tested');
    const next = page.indexOf('\n## ', start + 1);
    const tested = page.slice(start, next);
    for (const version of SUPPORTED_TYPESCRIPT.match(/\d+\.\d+\.\d+/g) ?? []) {
      expect(tested, version).toContain(version);
    }
    expect(tested).toContain('distribution');
    expect(tested).toContain('typescript-6');
    expect(tested).toContain('typescript-7-1');
  });

  function assertReadmeRange(file: string, heading: string): void {
    // The real file: red on the base, which has no TypeScript line before the install command.
    expect(checkReadmeRange(file, read(file), heading)).toEqual([]);

    // The helper, fed synthetic texts of this file name.
    const ts6 = typescriptSixPart(SUPPORTED_TYPESCRIPT);
    const good = `# Title\n\n${heading}\n\n${NOTICE(SUPPORTED_TYPESCRIPT, ts6)}\n\n${INSTALL_BLOCK}\n`;
    expect(checkReadmeRange(file, good, heading)).toEqual([]);

    const wrongRange = `# Title\n\n${heading}\n\n${NOTICE('~5.9.3 || ~6.0.3 || ~7.1.1', ts6)}\n\n${INSTALL_BLOCK}\n`;
    const afterInstall = `# Title\n\n${heading}\n\n${INSTALL_BLOCK}\n\n${NOTICE(SUPPORTED_TYPESCRIPT, ts6)}\n`;
    const beforeHeading = `# Title\n\n${NOTICE(SUPPORTED_TYPESCRIPT, ts6)}\n\n${heading}\n\n${INSTALL_BLOCK}\n`;
    const noInstall = `# Title\n\n${heading}\n\n${NOTICE(SUPPORTED_TYPESCRIPT, ts6)}\n`;
    const noHeading = `# Title\n\n${NOTICE(SUPPORTED_TYPESCRIPT, ts6)}\n\n${INSTALL_BLOCK}\n`;

    const cases: [string, string, string][] = [
      ['wrong range', wrongRange, 'the range'],
      ['line after the install command', afterInstall, 'the range'],
      ['line before the heading', beforeHeading, 'the range'],
      ['no NeoSyringe install command', noInstall, 'no NeoSyringe install command'],
      ['heading missing', noHeading, 'is missing'],
    ];
    for (const [label, text, cause] of cases) {
      const problems = checkReadmeRange(file, text, heading);
      expect(problems.length, label).toBeGreaterThan(0);
      for (const problem of problems) expect(problem, label).toContain(file);
      expect(problems.join('\n'), label).toContain(cause);
    }
  }

  it('README.md states the TypeScript range and the TypeScript 6 install between its Installation heading and its first NeoSyringe install command', () => {
    assertReadmeRange('README.md', '## 📦 Installation');
  });

  it('packages/unplugin/README.md states the TypeScript range and the TypeScript 6 install between its Installation heading and its first NeoSyringe install command', () => {
    assertReadmeRange('packages/unplugin/README.md', '## Installation');
  });

  it('both READMEs link the GitHub copy of the TypeScript 7 status page, not its redirect', () => {
    expect(existsSync(path.join(root, 'contributing/release/typescript-7.md'))).toBe(true);
    for (const file of ['README.md', 'packages/unplugin/README.md']) {
      expect(read(file), file).toContain(`](${STATUS_PAGE})`);
    }
  });
});
