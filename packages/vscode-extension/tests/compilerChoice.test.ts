import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { PACKAGE, cleanUp, containerWithMissing, endTest, loadExtension, makeWorkspace, prepareExtension, shippedVersion, track, versionOf } from './helpers/extensionHost';

// Acceptance line -> test:
// A1 a trusted workspace reads with its TypeScript, native on 7.1.2, else classic
// A1 no TypeScript, 7.0.2 or untrust use the shipped compiler, a grant re-selects
// A1 the manifest supports untrusted workspaces as limited
// A2 the output channel names the compiler and why
//
// The built extension runs on a temporary workspace whose `node_modules/typescript` is the compiler named: the 7.1.2 package of
// core (`typescript-native`), the workspace `typescript` of this package (5.9.3 or 6.0.3 by the job), a `7.0.2` package, or none.
// `vscode` is the only replacement. Needs `pnpm build`.

const SHIPPED = shippedVersion();
const compilerLines = (lines: string[]): string[] => lines.filter((line) => line.startsWith('compiler:') || line.startsWith('why:'));

beforeAll(prepareExtension);
afterEach(endTest);
afterAll(cleanUp);

it('a trusted workspace reads with its TypeScript, native on 7.1.2, else classic', { timeout: 120_000 }, async () => {
  const seven = track(makeWorkspace('seven-one', containerWithMissing(0)));
  const onSeven = loadExtension(seven, true);
  await onSeven.show();
  expect(compilerLines(onSeven.outputLines)).toEqual([`compiler: typescript-native ${versionOf(seven)}`]);
  expect(versionOf(seven)).toBe('7.1.2');
  expect(onSeven.pages.at(-1)).toContain('Service');
  await endTest();

  const classic = track(makeWorkspace('workspace', containerWithMissing(0)));
  const onClassic = loadExtension(classic, true);
  await onClassic.show();
  expect(compilerLines(onClassic.outputLines)).toEqual([`compiler: typescript-classic ${versionOf(classic)}`]);
  expect(onClassic.pages.at(-1)).toContain('Service');
});

it('no TypeScript, 7.0.2 or untrust use the shipped compiler, a grant re-selects', { timeout: 180_000 }, async () => {
  const none = track(makeWorkspace('none', containerWithMissing(0)));
  const withNone = loadExtension(none, true);
  await withNone.show();
  expect(compilerLines(withNone.outputLines)[0]).toBe(`compiler: typescript-classic ${SHIPPED}`);
  expect(withNone.pages.at(-1)).toContain('Service');
  await endTest();

  const old = track(makeWorkspace('seven-zero', containerWithMissing(0)));
  const withOld = loadExtension(old, true);
  await withOld.show();
  expect(compilerLines(withOld.outputLines)[0]).toBe(`compiler: typescript-classic ${SHIPPED}`);
  expect(withOld.pages.at(-1)).toContain('Service');
  await endTest();

  const seven = track(makeWorkspace('seven-one', containerWithMissing(0)));
  const untrusted = loadExtension(seven, false);
  await untrusted.show();
  expect(compilerLines(untrusted.outputLines)[0]).toBe(`compiler: typescript-classic ${SHIPPED}`);
  const before = untrusted.pages.length;
  untrusted.grantTrust();
  await untrusted.nextPage(before);
  expect(compilerLines(untrusted.outputLines).filter((line) => line.startsWith('compiler:')).at(-1)).toBe('compiler: typescript-native 7.1.2');
});

it('the manifest supports untrusted workspaces as limited', () => {
  const manifest = JSON.parse(readFileSync(path.join(PACKAGE, 'package.json'), 'utf8')) as {
    capabilities?: { untrustedWorkspaces?: { supported?: unknown; description?: unknown } };
  };
  expect(manifest.capabilities?.untrustedWorkspaces?.supported).toBe('limited');
  expect(typeof manifest.capabilities?.untrustedWorkspaces?.description).toBe('string');
  expect(String(manifest.capabilities?.untrustedWorkspaces?.description).length).toBeGreaterThan(0);
});

it('the output channel names the compiler and why', { timeout: 180_000 }, async () => {
  const cases = [
    { kind: 'seven-one', trusted: true, lines: ['compiler: typescript-native 7.1.2'] },
    { kind: 'seven-zero', trusted: true, lines: [`compiler: typescript-classic ${SHIPPED}`, 'why: unsupported version'] },
    { kind: 'seven-one', trusted: false, lines: [`compiler: typescript-classic ${SHIPPED}`, 'why: untrusted workspace'] },
  ] as const;
  for (const { kind, trusted, lines } of cases) {
    const workspace = track(makeWorkspace(kind, containerWithMissing(0)));
    const host = loadExtension(workspace, trusted);
    await host.show();
    expect(compilerLines(host.outputLines), `${kind} ${trusted ? 'trusted' : 'untrusted'}`).toEqual(lines);
    await endTest();
  }
});

/** A workspace whose `typescript` package exports `exported`, the source of a CommonJS value. */
function workspaceExporting(exported: string): string {
  const root = track(makeWorkspace('none', containerWithMissing(0)));
  const modules = path.join(root, 'node_modules/typescript');
  mkdirSync(modules);
  writeFileSync(path.join(modules, 'package.json'), JSON.stringify({ name: 'typescript', main: 'index.js' }));
  writeFileSync(path.join(modules, 'index.js'), `module.exports = ${exported};\n`);
  return root;
}

it('no TypeScript, no string version or a null export says why the shipped compiler reads', { timeout: 180_000 }, async () => {
  const cases = [
    { name: 'no TypeScript', workspace: () => track(makeWorkspace('none', containerWithMissing(0))) },
    { name: 'no string version', workspace: () => workspaceExporting('{ version: 7 }') },
    { name: 'a null export', workspace: () => workspaceExporting('null') },
  ];
  for (const { name, workspace } of cases) {
    const host = loadExtension(workspace(), true);
    await host.show();
    expect(compilerLines(host.outputLines), name).toEqual([`compiler: typescript-classic ${SHIPPED}`, 'why: no workspace TypeScript']);
    await endTest();
  }
});
