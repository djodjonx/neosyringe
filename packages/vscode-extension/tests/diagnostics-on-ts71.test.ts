import { createRequire } from 'node:module';
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { REPO, cleanUp, cliReport, containerWithMissing, descendantsRunning, endTest, loadExtension, makeWorkspace, offsetOf, prepareExtension, track, type PublishedDiagnostic } from './helpers/extensionHost';

// Acceptance line -> test:
// A3 zero, one and many errors equal the CLI report on 7.1.2
// A3 a second analysis after the fix clears the diagnostics
// A5 no compiler child after deactivate or folder removal, and a re-open
//
// The built extension and the built CLI run on a temporary workspace whose `typescript` is the 7.1.2 package of core.
// `vscode` is the only replacement. Needs `pnpm build`. Not run by the jobs that have no 7.1.2: it is a step of `TypeScript 7.1`.

const NATIVE = `typescript-${process.platform}-`;
const byPosition = <T extends { line: number; column: number }>(entries: T[]): T[] => [...entries].sort((a, b) => a.line - b.line || a.column - b.column);

beforeAll(prepareExtension);
afterEach(endTest);
afterAll(cleanUp);

/** Waits for the compiler child to end: `close()` only asks it to, so it can outlive the answer for a moment. */
async function compilerEnded(message: string): Promise<void> {
  await vi.waitFor(() => expect(descendantsRunning(NATIVE), message).toEqual([]), { timeout: 10_000, interval: 50 });
}

function shown(workspace: string, published: PublishedDiagnostic[]) {
  return byPosition(published.map((entry) => ({
    code: entry.code,
    message: entry.message,
    file: path.relative(workspace, entry.file).split(path.sep).join('/'),
    line: entry.start.line + 1,
    column: entry.start.character + 1,
    entry,
  })));
}

it('zero, one and many errors equal the CLI report on 7.1.2', { timeout: 300_000 }, async () => {
  for (const count of [0, 1, 3]) {
    const workspace = track(makeWorkspace('seven-one', containerWithMissing(count), true));
    const host = loadExtension(workspace, true);
    await host.show();
    const expected = byPosition(cliReport(workspace));
    const actual = shown(workspace, host.diagnostics());
    expect(expected, `${count}: the CLI reports ${count}`).toHaveLength(count);
    expect(actual.map(({ code, message, file, line, column }) => ({ code, message, file, line, column })), `${count} errors`)
      .toEqual(expected.map(({ code, message, file, line, column }) => ({ code, message, file, line, column })));
    // The range ends with the `token:` property of the container: `token: Service0`.
    const text = readFileSync(path.join(workspace, 'src/app.ts'), 'utf8');
    actual.forEach((shownError, index) => {
      const { start, end } = shownError.entry;
      expect(text.slice(offsetOf(text, start), offsetOf(text, end)), `${count}: range ${index}`).toBe(`token: ${expected[index]?.chain?.[0]}`);
    });
    await endTest();
  }
});

it('a second analysis after the fix clears the diagnostics', { timeout: 120_000 }, async () => {
  const workspace = track(makeWorkspace('seven-one', containerWithMissing(2)));
  const host = loadExtension(workspace, true);
  await host.show();
  expect(host.diagnostics()).toHaveLength(2);
  const before = host.pages.length;
  writeFileSync(path.join(workspace, 'src/app.ts'), containerWithMissing(0));
  host.save(path.join(workspace, 'src/app.ts'));
  await host.nextPage(before);
  expect(host.diagnostics()).toEqual([]);
});

it.skipIf(process.platform === 'win32')('no compiler child after deactivate or folder removal, and a re-open', { timeout: 300_000 }, async () => {
  // The probe sees a compiler child: one started here is found, and gone once closed.
  const load = createRequire(path.join(realpathSync(path.join(REPO, 'packages/core/node_modules/typescript-native')), 'package.json'));
  const api = new (load('typescript/sync').API as new (options: object) => { close(): void })({ cwd: REPO });
  try {
    expect(descendantsRunning(NATIVE).length, 'a live 7.1.2 child is seen').toBeGreaterThan(0);
  } finally {
    api.close();
  }
  await compilerEnded('a closed child is not seen');

  const workspace = track(makeWorkspace('seven-one', containerWithMissing(1)));
  const first = loadExtension(workspace, true);
  await first.show();
  const opened = first.diagnostics();
  expect(opened).toHaveLength(1);
  await compilerEnded('the analysis ended');
  first.deactivate();
  await endTest();

  const second = loadExtension(workspace, true);
  await second.show();
  expect(second.diagnostics(), 'a re-open').toEqual(opened);
  second.removeFolder();
  expect(second.diagnostics(), 'the removed folder keeps no diagnostic').toEqual([]);
  await second.show();
  expect(second.diagnostics(), 'a re-open after the removal').toEqual(opened);
});

/** Opens the panel and returns once a 7.1.2 child runs: the analysis is in flight. */
async function openAndWaitForChild(workspace: string) {
  const host = loadExtension(workspace, true);
  host.open();
  await vi.waitFor(() => expect(descendantsRunning(NATIVE).length).toBeGreaterThan(0), { timeout: 60_000, interval: 5 });
  return host;
}

/** About 30 000 small classes: the analysis runs for about half a second, long enough to end the extension in the middle of it. */
function busyWorkspace(): string {
  const workspace = makeWorkspace('seven-one', containerWithMissing(1));
  for (let file = 0; file < 3000; file += 1) {
    const classes: string[] = [];
    for (let index = 0; index < 10; index += 1) {
      const previous = index > 0 ? `User${file}_${index - 1}` : `Dep${file}_0`;
      classes.push(`export class Dep${file}_${index} {}`, `export class User${file}_${index} { constructor(readonly dep: Dep${file}_${index}, readonly previous: ${previous}) {} }`);
    }
    writeFileSync(path.join(workspace, `src/file${file}.ts`), `${classes.join('\n')}\n`);
  }
  return workspace;
}

it.skipIf(process.platform === 'win32')('an analysis in flight ends with deactivate or a folder removal: no compiler child, no answer', { timeout: 300_000 }, async () => {
  for (const ending of ['deactivate', 'removeFolder'] as const) {
    const workspace = track(busyWorkspace());
    const host = loadExtension(workspace, true);
    host.open();
    await vi.waitFor(() => expect(descendantsRunning(NATIVE).length, 'the analysis is in flight').toBeGreaterThan(0), { timeout: 60_000, interval: 5 });
    host[ending]();
    await vi.waitFor(() => expect(descendantsRunning(NATIVE), `after ${ending} in flight`).toEqual([]), { timeout: 10_000, interval: 50 });
    // The analysis would end by itself in half a second: a worker that was not stopped answers, and the page gets something to show.
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    expect(host.pages, `${ending}: the page`).toEqual([]);
    expect(host.diagnostics(), `${ending}: the diagnostics`).toEqual([]);
    await endTest();
  }
});
