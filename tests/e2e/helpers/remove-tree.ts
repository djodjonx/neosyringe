import { rmSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

const RETRY_CODES = new Set(['ENOTEMPTY', 'EBUSY', 'EPERM']);

/**
 * rmSync(dir, { recursive, force }), run again from the top when it fails with ENOTEMPTY, EBUSY or EPERM.
 * A directory an Rspack build just used can gain a child while it is removed (issue #147: ENOTEMPTY on
 * `<cache>/production`). Running the whole removal again deletes that child. rmSync's `maxRetries` would not.
 */
export async function removeTree(dir: string, attempts = 10, waitMs = 50): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      rmSync(dir, { recursive: true, force: true });
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (attempt >= attempts || code === undefined || !RETRY_CODES.has(code)) throw error;
      await delay(waitMs);
    }
  }
}
