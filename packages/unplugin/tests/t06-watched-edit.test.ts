import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { watchedEdit } from './helpers/watched-edit';

const OLD = 'export const value = 1;\n';
const NEW = 'export const value = 2;\n';
const BOUND = 1000;
const EVERY = 100;
const dirs: string[] = [];

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A real file, a watcher the test drives, and the edit under test. */
function start() {
  const dir = mkdtempSync(path.join(tmpdir(), 't06-edit-'));
  dirs.push(dir);
  const file = path.join(dir, 'container.ts');
  writeFileSync(file, OLD);
  const watcher = new EventEmitter();
  let fire: () => void = () => {};
  const done = new Promise<void>((resolve) => {
    fire = resolve;
  });
  // What the file held each time the helper armed the hook.
  const armedOn: string[] = [];
  const edit = { outcome: 'pending' };
  watchedEdit({
    watcher,
    file,
    content: NEW,
    arm: () => {
      armedOn.push(readFileSync(file, 'utf8'));
    },
    done,
    boundMs: BOUND,
    everyMs: EVERY,
  }).then(
    () => {
      edit.outcome = 'resolved';
    },
    (error: unknown) => {
      edit.outcome = error instanceof Error ? error.message : String(error);
    },
  );
  return {
    dir,
    file,
    edit,
    armedOn,
    fire: () => fire(),
    content: () => readFileSync(file, 'utf8'),
    change: (changed = file) => watcher.emit('change', changed),
    listeners: () => watcher.listenerCount('change'),
  };
}

describe('T06 watched edit', () => {
  it('T06-DW1 writes the new content only after a change event for that file', async () => {
    const run = start();
    await vi.advanceTimersByTimeAsync(3 * EVERY);
    expect(run.content()).toBe(OLD);
    expect(run.armedOn).toEqual([]);

    // A write the watcher did not see is made again.
    writeFileSync(run.file, '');
    await vi.advanceTimersByTimeAsync(EVERY);
    expect(run.content()).toBe(OLD);

    run.change(path.join(run.dir, 'other.ts'));
    expect(run.content()).toBe(OLD);
    expect(run.armedOn).toEqual([]);

    run.change();
    expect(run.armedOn).toEqual([OLD]);
    expect(run.content()).toBe(NEW);
  });

  it('T06-DW2 rejects naming the file when the watcher reports no change', async () => {
    const run = start();
    run.change(path.join(run.dir, 'other.ts'));
    await vi.advanceTimersByTimeAsync(BOUND - 1);
    expect(run.edit.outcome).toBe('pending');
    await vi.advanceTimersByTimeAsync(1);
    expect(run.edit.outcome).toBe(`no change event for ${run.file} within ${BOUND} ms`);
    expect(run.content()).toBe(OLD);
    expect(run.listeners()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('T06-DW3 rejects naming the file and the hook when watchChange never fires', async () => {
    const run = start();
    // The second wait has its own bound, counted from the change event.
    await vi.advanceTimersByTimeAsync(BOUND / 2);
    run.change();
    await vi.advanceTimersByTimeAsync(BOUND - 1);
    expect(run.edit.outcome).toBe('pending');
    await vi.advanceTimersByTimeAsync(1);
    expect(run.edit.outcome).toBe(`no watchChange after writing ${run.file} within ${BOUND} ms`);
    expect(run.listeners()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('T06-DW4 rewrites the new content until watchChange fires', async () => {
    const run = start();
    run.change();
    expect(run.content()).toBe(NEW);
    for (let dropped = 0; dropped < 2; dropped += 1) {
      writeFileSync(run.file, OLD);
      await vi.advanceTimersByTimeAsync(EVERY);
      expect(run.content()).toBe(NEW);
    }
    // A second change event does not arm again.
    run.change();
    expect(run.armedOn).toHaveLength(1);

    run.fire();
    await vi.advanceTimersByTimeAsync(0);
    expect(run.edit.outcome).toBe('resolved');
    writeFileSync(run.file, OLD);
    await vi.advanceTimersByTimeAsync(2 * BOUND);
    expect(run.content()).toBe(OLD);
    expect(run.listeners()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('T06-DW5 rejects and stops rewriting when the folder is removed during the wait', async () => {
    for (const changeSeen of [false, true]) {
      const run = start();
      if (changeSeen) run.change();
      rmSync(run.dir, { recursive: true, force: true });
      await vi.advanceTimersByTimeAsync(EVERY);
      expect(run.edit.outcome).toContain('ENOENT');
      expect(run.listeners()).toBe(0);
      expect(vi.getTimerCount()).toBe(0);
    }
  });
});
