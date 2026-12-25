import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The errors of a resolve call are errors of the webpack or Rspack compilation: the callback `error` stays empty. A build
// script finds them on the stats, and the page of the site has to say so.

const page = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../docs/guide/setup/webpack.md');

describe('the webpack page', () => {
  it('the webpack page names stats.hasErrors()', () => {
    expect(readFileSync(page, 'utf8')).toContain('stats.hasErrors()');
  });
});
