import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const script = path.join(root, 'scripts/ci/consumer-types.mjs');

const TSCONFIG = `{
  "compilerOptions": {
    "strict": true,
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "noEmit": true,
    "skipLibCheck": true
  },
  "files": ["consumer.ts"]
}
`;

function writeProject(dir: string, source: string, expectFile?: string): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'tsconfig.json'), TSCONFIG);
  writeFileSync(path.join(dir, 'consumer.ts'), source);
  if (expectFile !== undefined) writeFileSync(path.join(dir, 'expected-diagnostic.txt'), expectFile);
}

function run(args: string[]) {
  return spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: 'utf8' });
}

describe('consumer-types harness', () => {
  it('positive passes', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'neosyringe-consumer-ok-'));
    try {
      writeProject(dir, 'const value: number = 1;\nexport const checked = value;\n');
      expect(run([dir]).status).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('negative with the expected code passes', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'neosyringe-consumer-neg-'));
    try {
      writeProject(dir, 'const value: number = "no";\nexport const checked = value;\n', 'TS2322');
      expect(run([dir, '--expect-file', 'expected-diagnostic.txt']).status).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('each expected line is required', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'neosyringe-consumer-lines-'));
    try {
      writeProject(
        dir,
        'const value: number = "no";\nexport const checked = value;\n',
        'TS2322\nnumber',
      );
      expect(run([dir, '--expect-file', 'expected-diagnostic.txt']).status).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('missing second expected line fails', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'neosyringe-consumer-second-'));
    try {
      writeProject(
        dir,
        'const value: number = "no";\nexport const checked = value;\n',
        'TS2322\nTS9999',
      );
      expect(run([dir, '--expect-file', 'expected-diagnostic.txt']).status).not.toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('absent diagnostic fails', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'neosyringe-consumer-miss-'));
    try {
      writeProject(dir, 'const value: number = "no";\nexport const checked = value;\n', 'TS9999');
      expect(run([dir, '--expect-file', 'expected-diagnostic.txt']).status).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('missing dir fails', () => {
    const missing = path.join(tmpdir(), 'neosyringe-consumer-missing-does-not-exist');
    expect(run([missing]).status).toBe(1);
  });

  it('the harness config sets no baseUrl', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'neosyringe-consumer-baseurl-'));
    try {
      mkdirSync(dir, { recursive: true });
      writeFileSync(path.join(dir, 'tsconfig.json'), TSCONFIG);
      writeFileSync(path.join(dir, 'helper.ts'), 'export const value = 1;\n');
      writeFileSync(path.join(dir, 'consumer.ts'), "import { value } from 'helper';\nexport const checked = value;\n");
      const result = run([dir]);
      const output = `${result.stdout}\n${result.stderr}`;
      expect(result.status).not.toBe(0);
      expect(output).toContain('TS2307');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    const fixture = JSON.parse(readFileSync(path.join(root, 'tests/consumer-types/positive/tsconfig.json'), 'utf8')) as {
      compilerOptions?: { baseUrl?: string };
    };
    expect(fixture.compilerOptions?.baseUrl).toBeUndefined();
    expect(readFileSync(path.join(root, 'scripts/ci/consumer-types.mjs'), 'utf8')).not.toContain("baseUrl: '.'");
  });
});
