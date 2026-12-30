import { afterEach, describe, expect, it } from 'vitest';
import { answerOf, bundle, checkOf, monorepo, workspace } from './helpers/check-and-run';

/** #637: every build refuses a provider or a `resolve` argument with no value at run time. Real webpack, real transformer. */

const SLOW = 120_000;
const R = 'export class Reel { run(): number { return 1; } }\nexport class Other {}\n';
const HEAD = "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';\n";
const BASE = 'interface Base { run(): number }\n';
const MISSING = 'unresolved-import "Reell" at src/main.ts:';
const NEAR = "'\"./r\"' has no exported member named 'Reell'. Did you mean 'Reel'?";
const TYPE_ONLY = "NEO_TOKEN_UNSUPPORTED: type-only-class 'A' is imported as a type only, so this name holds no class at run time.";

/** `main.ts` with a container that registers an interface with the class `provider`, after `imports`. */
const provided = (imports: string, provider: string, answer = 'box.resolve(useInterface<Base>()).run()'): string =>
  `${HEAD}${imports}\n${BASE}export const box = defineBuilderConfig({ injections: [{ token: useInterface<Base>(), provider: ${provider} }] });\n`
  + `export const answer = ${answer};\n`;

/** A container in its own file, so `main.ts` declares none. */
const CONTAINER = `${HEAD}import { Reel } from './r';\nexport const box = defineBuilderConfig({ injections: [{ token: Reel }] });\n`;
const resolving = (imports: string, read: string): string => `import { box } from './container';\n${imports}\nexport const answer = ${read};\n`;

afterEach(async () => {
  await workspace.release();
});

const project = (main: string, files: Record<string, string> = {}): string => monorepo({ 'src/main.ts': main, 'src/r.ts': R, ...files }, {});

/** What the webpack build of `folder` throws, `''` when it passes. */
async function refusal(folder: string): Promise<string> {
  try {
    await bundle(folder, 'webpack');
    return '';
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

describe('a name with no value at run time in a build', { timeout: SLOW }, () => {
  it('A1 provider', async () => {
    // No read of the refused registration: it would add its own missing provider.
    const folder = project(provided("import { Reell } from './r';", 'Reell', 'box'));

    const checked = checkOf(folder);
    expect(checked).toHaveLength(1);
    expect(checked[0]).toContain(`NEO_CONFIG_UNSUPPORTED: ${MISSING}2:10. ${NEAR}`);
    expect(checked[0]).toContain('main.ts:4:');
    const built = await refusal(folder);
    expect(built).toContain(`NEO_CONFIG_UNSUPPORTED: ${MISSING}2:10. ${NEAR}`);
    expect(built).toContain('main.ts:4:');
  });

  it('A2 no container', async () => {
    const folder = project(resolving("import { Reell } from './r';", 'box.resolve(Reell)'), { 'src/container.ts': CONTAINER });
    const message = `NEO_TOKEN_UNSUPPORTED: ${MISSING}2:10. ${NEAR}`;

    expect(checkOf(folder).join('\n')).toContain(message);
    const built = await refusal(folder);
    expect(built).toContain(message);
    expect(built).toContain('main.ts:3:23');
  });

  it('A2 type only name', async () => {
    const folder = project(resolving("import { Port } from './port';", 'box.resolve(Port)'), {
      'src/container.ts': CONTAINER,
      'src/port.ts': 'export interface Port { run(): number }\n',
    });
    const message = "NEO_TOKEN_UNSUPPORTED: type-only-name 'Port' is declared as a type only, so this name holds no value at run time.";

    expect(checkOf(folder).join('\n')).toContain(message);
    const built = await refusal(folder);
    expect(built).toContain(message);
    expect(built).toContain('Fix: Name a class, or write useInterface<T>() as the token of an interface or a type.');
    expect(built).toContain('main.ts:3:23');
  });

  it('A3 no container', async () => {
    const folder = project(resolving("import type { Reel as A } from './r';", 'box.resolve(A)'), { 'src/container.ts': CONTAINER });

    expect(checkOf(folder).join('\n')).toContain(TYPE_ONLY);
    const built = await refusal(folder);
    expect(built).toContain(TYPE_ONLY);
    expect(built).toContain('main.ts:3:23');
  });

  it('A4 proposed name', async () => {
    const written = provided("import { Reell } from './r';", 'Reell');
    const message = await refusal(project(written));
    const [, wrong, near] = /no exported member named '(\w+)'\. Did you mean '(\w+)'\?/.exec(message) ?? [];
    expect([wrong, near], message).toEqual(['Reell', 'Reel']);

    expect(await answerOf(project(written.replaceAll(wrong!, near!)), 'webpack')).toBe(1);
  });

  it('A5 override', async () => {
    const calls = {
      override: ['box.override(Reell, () => new Reel())', 'box.override(A, () => new Reel())'],
      overrideMany: ['box.overrideMany([[Reell, () => new Reel()]])', 'box.overrideMany([[A, () => new Reel()]])'],
    };
    const imports = "import { Reel } from './r';\nimport { Reell } from './r';\nimport type { Reel as A } from './r';";
    for (const [name, [missing, typeOnly]] of Object.entries(calls)) {
      const absent = await refusal(project(resolving(imports, missing!), { 'src/container.ts': CONTAINER }));
      expect(absent, name).toContain(`NEO_TOKEN_UNSUPPORTED: ${MISSING}3:10. ${NEAR}`);
      const unread = await refusal(project(resolving(imports, typeOnly!), { 'src/container.ts': CONTAINER }));
      expect(unread, name).toContain(TYPE_ONLY);
    }
  });

  it('A7 accepted', async () => {
    const main = [
      HEAD.trimEnd(),
      "import * as shorty from 'shorty';",
      "import * as stars from './star';",
      "import { Legacy } from './legacy.js';",
      "import { Again } from './barrel';",
      "import Def from './def';",
      "import * as ns from './r';",
      "import type { Base } from './base';",
      "import { Reell } from './r';",
      'interface Old { run(): number }',
      'interface Kept {}',
      'const K = ns.Reel;',
      'export const box = defineBuilderConfig({ injections: [',
      '  { token: Again }, { token: Def },',
      '  { token: useInterface<Old>(), provider: Legacy },',
      '  { token: useInterface<Base>(), provider: Again },',
      '  { token: useInterface<Kept>(), useValue: Reell },',
      '] });',
      'const unused = () => [box.resolve(shorty.Thing), box.resolve(Legacy)];',
      'export const answer = [box.resolve(useInterface<Base>()).run(), box.resolve(K).run(), box.resolve(ns.Reel).run(), box.resolve(Def).run(), box.resolve(useInterface<Old>()).run(), box.resolve(stars.sub.Reel).run(), typeof unused];',
      '',
    ].join('\n');
    const files = {
      'src/shorty.d.ts': "declare module 'shorty';\n",
      'src/star.ts': "export * as sub from 'shorty';\n",
      'src/legacy.js': 'export class Legacy { run() { return 2; } }\n',
      'src/barrel.ts': "export { Reel as Again } from './r';\nexport * from './r';\n",
      'src/def.ts': 'export default class Def { run(): number { return 3; } }\n',
      'src/base.ts': 'export interface Base { run(): number }\n',
      'node_modules/shorty/package.json': JSON.stringify({ name: 'shorty', version: '1.0.0', type: 'module', main: 'index.js' }),
      'node_modules/shorty/index.js': "export class Thing {}\nexport { Reel } from '../../src/r.ts';\n",
    };

    expect(await refusal(project(resolving("import { Reell } from './r';", 'box.resolve(Reell)'), { 'src/container.ts': CONTAINER })))
      .toContain(`NEO_TOKEN_UNSUPPORTED: ${MISSING}2:10. ${NEAR}`);
    expect(await answerOf(project(main, files), 'webpack')).toEqual([1, 1, 1, 3, 2, 1, 'function']);
  });

  it('A7 alias', async () => {
    const files = {
      'src/container.ts': CONTAINER,
      'node_modules/aliased/package.json': JSON.stringify({ name: 'aliased', version: '1.0.0', type: 'module', exports: { '.': { webpack: './index.js' } } }),
      'node_modules/aliased/index.js': "export { Reel } from '../../src/r.ts';\n",
    };
    expect(await refusal(project(resolving("import type { Reel as A } from './r';", 'box.resolve(A)'), files))).toContain(TYPE_ONLY);

    expect(await answerOf(project(resolving("import { Reel as Far } from 'aliased';", 'box.resolve(Far).run()'), files), 'webpack')).toBe(1);
  });
});
