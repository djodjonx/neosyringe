import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { NEO, Workspace, outcome } from './helpers/session-harness';

/**
 * Topic 04, step 6: a tsconfig with `references` is not followed. The plugin says so with a stable code, once per
 * plugin instance, and still analyses the root project (a warning, not an error).
 */

const workspace = new Workspace();
afterEach(() => workspace.release());

describe('T04 tsconfig references', () => {
  it('T04-F1 the references warning carries NEO_PROJECT_REFERENCES_UNSUPPORTED once per instance', () => {
    const dir = workspace.tempDir('t04-f1-');
    workspace.chdir(dir);
    workspace.writeFiles(dir, {
      'sub/tsconfig.json': JSON.stringify({ compilerOptions: { composite: true, target: 'ES2022', module: 'ESNext' }, include: ['*.ts'] }),
      'sub/dep.ts': 'export class Dep { constructor() {} }\n',
      'app.ts': `${NEO}\nimport { Dep } from './sub/dep';\nexport const c = defineBuilderConfig({ injections: [{ token: Dep }] });\n`,
    });
    const config = workspace.writeTsconfig(dir, {}, { include: ['*.ts'], references: [{ path: './sub' }] });
    const hooks = workspace.vite(config);
    const app = path.join(dir, 'app.ts');
    const notices: string[] = [];
    const context = { warn: (message: string) => { notices.push(message); } };
    expect(outcome(() => hooks.transform(app, undefined, context))).toContain('new Dep()');
    expect(outcome(() => hooks.transform(app, undefined, context))).toContain('new Dep()');
    expect(notices).toHaveLength(1);
    expect(notices[0].startsWith('NEO_PROJECT_REFERENCES_UNSUPPORTED:')).toBe(true);
  });
});
