import { afterEach, describe, expect, it } from 'vitest';
import { answerOf, bundle, monorepo, workspace } from './helpers/check-and-run';

/** #582: every build refuses a registration that names a class imported as a type only. Real bundler, real transformer. */

const SLOW = 120_000;
const MESSAGE = "NEO_TOKEN_UNSUPPORTED: type-only-class 'A' is imported as a type only, so this name holds no class at run time.";
const FIX = 'Fix: Import the class as a value, without type on the import. When a module exports it as a type only (export type), export it as a value there.';

const K = "export interface IA { id: string }\nexport class A implements IA { id = 'a' }\n";
const HEAD = "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';\n";
const REGISTRATIONS = {
  token: ['{ token: A }', 'box.resolve(A).id'],
  provider: ['{ token: port, provider: A }', 'box.resolve(port).id'],
  dependency: ['{ token: A }, { token: port, useFactory: true, dependencies: [A], provider: (c) => c.resolve(A) }', 'box.resolve(port).id'],
} as const;

/** `main.ts` with one container, the class brought in by `imports`. */
const main = (imports: string, registrations: string, read: string): string =>
  `${HEAD}${imports}\nconst port = useInterface<IA>();\nexport const box = defineBuilderConfig({ injections: [${registrations}] });\nexport const answer = ${read};\n`;

afterEach(async () => {
  await workspace.release();
});

const project = (text: string, barrel = ''): string => monorepo({ 'src/main.ts': text, 'src/k.ts': K, 'src/barrel.ts': barrel }, {});

/** What the Vite build of `main` throws, `''` when it passes. */
async function refusal(folder: string): Promise<string> {
  try {
    await bundle(folder, 'vite');
    return '';
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

describe('a class imported as a type only in a build', { timeout: SLOW }, () => {
  it('A8 build fails', async () => {
    for (const [name, [registrations, read]] of Object.entries(REGISTRATIONS)) {
      const message = await refusal(project(main("import type { A, IA } from './k';", registrations, read)));
      expect(message, name).toContain(MESSAGE);
      expect(message, name).toMatch(/main\.ts:4:/);
    }
  });

  it('A6 fixed build runs', async () => {
    const [registrations, read] = REGISTRATIONS.provider;
    const cases = {
      import: {
        broken: project(main("import type { A, IA } from './k';", registrations, read)),
        fixed: project(main("import { A, type IA } from './k';", registrations, read)),
      },
      barrel: {
        broken: project(main("import { A } from './barrel';\nimport type { IA } from './k';", registrations, read), "export type { A } from './k';\n"),
        fixed: project(main("import { A } from './barrel';\nimport type { IA } from './k';", registrations, read), "export { A } from './k';\n"),
      },
    };
    for (const [name, { broken, fixed }] of Object.entries(cases)) {
      const message = await refusal(broken);
      expect(message, name).toContain(MESSAGE);
      expect(message, name).toContain(FIX);
      expect(await answerOf(fixed, 'vite'), name).toBe('a');
    }
  });
});
