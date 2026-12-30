import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  aliasTarget,
  declared,
  duplicateContainer,
  factoryEntry,
  lineColumn,
  otherInstantiation,
  sameNameOtherFile,
  undeclared,
  unexportedName,
  type Mistake,
} from '../../core/tests/helpers/commonMistakes';
import { containerFile, removeProjects, writeProject } from '../../core/tests/helpers/unresolvedProject';

// Acceptance lines of #588 through `neosyringe --json`. Needs `pnpm build`.

const cli = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist/index.mjs');

afterEach(removeProjects);

interface Reported {
  file: string;
  line: number;
  column: number;
  message: string;
  chain?: string[];
  hint?: string;
}

function check(files: Readonly<Record<string, string>>): { status: number | null; errors: Reported[] } {
  const root = writeProject(files);
  const ran = spawnSync(process.execPath, [cli, '--json'], { cwd: root, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
  const report = JSON.parse(ran.stdout) as { errors: Reported[] };
  return { status: ran.status, errors: report.errors };
}

function expectReported({ files, errors }: Mistake): void {
  const ran = check(files);
  const place = (item: { file: string; line: number; column: number }) => `${item.file}:${item.line}:${item.column}`;
  const sorted = [...ran.errors].sort((left, right) => left.file.localeCompare(right.file) || left.line - right.line);
  expect(sorted.map((error) => [place(error), error.message])).toEqual(
    errors.map((error) => [place({ file: error.file, ...lineColumn(files[error.file]!, error.start) }), error.message]),
  );
  errors.forEach((error, index) => expect(sorted[index]?.hint).toContain(error.fix));
  errors.forEach((error, index) => {
    if (error.chain !== undefined) expect(sorted[index]?.chain?.join(' -> ')).toBe(error.chain);
  });
  expect(ran.status).toBe(1);
}

describe('the common mistakes on the command line', () => {
  it('A1 check', () => {
    expectReported(undeclared());
  }, 60_000);

  it('A1 fixed', () => {
    const before = check(undeclared().files);
    const after = check(declared());

    expect(before.errors.map((error) => error.hint)).toEqual(undeclared().errors.map((error) => error.fix));
    expect(after).toEqual({ status: 0, errors: [] });
  }, 60_000);

  it('A1 a declared interface keeps the fix of its type', () => {
    const container = containerFile(
      ['interface ILog {}', 'class Impl implements ILog {}'],
      ['{ token: ILog }'],
    ) + containerFile(['interface IFoo {}'], ['{ token: useInterface<IFoo>(), provider: IFoo }'], 'Other').split('\n').slice(1).join('\n');

    const ran = check({ 'src/container.ts': container });

    expect(ran.errors.map((error) => [error.message, error.hint]).sort()).toEqual([
      [
        'NEO_CONFIG_UNSUPPORTED: provider must be a class name or a namespace member; this expression is not read.',
        'Rewrite this option in the form the message above accepts: the build reads only forms it can resolve without running your code.',
      ],
      [
        'NEO_TOKEN_UNSUPPORTED: anonymous-object',
        'Use a token the build can identify (an exported class, useInterface<T>() or useProperty()), and check that its import resolves.',
      ],
    ]);
  }, 60_000);

  it('A2 check', () => {
    expectReported(unexportedName());
  }, 60_000);

  it('A3 check', () => {
    const mistake = otherInstantiation();
    expectReported(mistake);
  }, 60_000);

  it('A4 check', () => {
    expectReported(sameNameOtherFile());
  }, 60_000);

  it('A5 check', () => {
    expectReported(duplicateContainer());
  }, 60_000);

  it('factory label check', () => {
    expectReported(factoryEntry());
  }, 60_000);

  it('alias label check', () => {
    expectReported(aliasTarget());
  }, 60_000);
});
