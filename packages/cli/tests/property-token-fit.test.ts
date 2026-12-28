import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { removeProjects, writeProject } from '../../core/tests/helpers/unresolvedProject';

// #580, A1 (MG-65): the command line refuses a property token that does not fit its parameter. Needs `pnpm build`.

const cli = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist/index.mjs');

afterEach(removeProjects);

describe('a property token on the command line', () => {
  it('check refuses text for number', () => {
    const root = writeProject({
      'src/container.ts': [
        "import { defineBuilderConfig, useProperty } from '@djodjonx/neosyringe';",
        'class Pricing { constructor(public rate: number) {} }',
        'export const app = defineBuilderConfig({',
        "  injections: [{ token: useProperty<string>(Pricing, 'rate'), useValue: '0.2' }],",
        '});',
        '',
      ].join('\n'),
    });

    const ran = spawnSync(process.execPath, [cli, '--json'], { cwd: root, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });

    const report = JSON.parse(ran.stdout) as { errors: Array<{ code?: string; file: string; line: number; message: string }> };
    expect(report.errors.map(({ code, file, line, message }) => [code, file, line, message])).toEqual([
      [
        'type-mismatch',
        'src/container.ts',
        4,
        "Type mismatch: useProperty<string>(Pricing, 'rate') does not fit parameter 'rate' of 'Pricing', which is 'number'. "
          + "Write useProperty<number>(Pricing, 'rate'), or give the parameter a type that accepts 'string'.",
      ],
    ]);
    expect(ran.status).toBe(1);
  }, 60_000);
});
