import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { NEO, Workspace, captured, outcome } from './helpers/session-harness';

/**
 * Topic 04, environments. Vite 6+ gives every environment its own session on one plugin instance. A declaration
 * file edited with no watcher event must reach each of them, not only the first one that probes the disk.
 */

const workspace = new Workspace();
afterEach(() => workspace.release());

const declared = (parameters: string): string =>
  `export declare class Extra {}\nexport declare class Dep { constructor(${parameters}); }\n`;

describe('T04 declaration stamps are per session', () => {
  it('T04-E1 a declaration edit with no event reaches the second environment', () => {
    const dir = workspace.tempDir('t04-e1-');
    workspace.chdir(dir);
    // types.d.ts is imported, not a root: only the import closure reaches it.
    workspace.writeTsconfig(dir, {}, { include: ['app.ts'] });
    workspace.writeFiles(dir, {
      'app.ts': `${NEO}\nimport { Dep } from './types';\nexport const c = defineBuilderConfig({ injections: [{ token: Dep }] });\n`,
      'types.d.ts': declared(''),
    });
    const hooks = workspace.vite(path.join(dir, 'tsconfig.json'));
    const app = path.join(dir, 'app.ts');
    const client = { environment: { name: 'client' } };
    const server = { environment: { name: 'ssr' } };
    expect(outcome(() => hooks.transform(app, undefined, client))).toContain('new Dep()');
    expect(outcome(() => hooks.transform(app, undefined, server))).toContain('new Dep()');
    writeFileSync(path.join(dir, 'types.d.ts'), declared('extra: Extra'));
    // the client probes the disk first and sees the edit
    expect(captured(() => hooks.transform(app, undefined, client))).toContain('Extra');
    // the server never saw it: its Program still holds the old text of the declaration
    expect(captured(() => hooks.transform(app, undefined, server))).toContain('Extra');
  });
});
