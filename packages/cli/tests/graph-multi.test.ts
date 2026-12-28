import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * The page written by the built `neosyringe-check --graph` draws each `multi: true` registration.
 * Runs the built binary (needs `pnpm build`).
 */

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const cli = path.join(repoRoot, 'packages/cli/dist/index.mjs');
const neosyringeTypes = path.join(repoRoot, 'packages/neosyringe/dist/index.d.mts');
const scratch: string[] = [];
const TEST_TIMEOUT = 30_000;

const SOURCE = [
  "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';",
  'export class Dep {}',
  'export interface Handler { handle(): void }',
  'export interface Bus { size: number }',
  'export class First implements Handler { handle(): void {} }',
  'export class Second implements Handler { constructor(readonly dep: Dep) {} handle(): void {} }',
  'export const container = defineBuilderConfig({',
  "  name: 'App',",
  '  injections: [',
  '    { token: Dep },',
  '    { token: useInterface<Handler>(), provider: First, multi: true },',
  '    { token: useInterface<Handler>(), provider: Second, multi: true },',
  '    { token: useInterface<Bus>(), useFactory: true, dependencies: [useInterface<Handler>()], provider: (handlers: Handler[]) => ({ size: handlers.length }) },',
  '  ],',
  '});',
  '',
].join('\n');

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function project(): string {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-graph-multi-')));
  scratch.push(root);
  mkdirSync(path.join(root, 'src'));
  writeFileSync(path.join(root, 'tsconfig.json'), JSON.stringify({
    compilerOptions: {
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'Bundler',
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      types: [],
      paths: { '@djodjonx/neosyringe': [neosyringeTypes] },
    },
    include: ['src'],
  }));
  writeFileSync(path.join(root, 'src/container.ts'), SOURCE);
  return root;
}

interface PageContainer {
  nodes: Array<{ id: string; label: string }>;
  edges: Array<{ source: string; target: string }>;
  stats: Record<string, number>;
}

describe('graph page multi registrations', { timeout: TEST_TIMEOUT }, () => {
  it('built binary --graph draws both providers of a multi token', () => {
    const root = project();
    const ran = spawnSync(process.execPath, [cli, '--graph', 'graph.html'], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, NO_COLOR: '1' },
    });
    expect(ran.status, ran.stderr).toBe(0);
    const html = readFileSync(path.join(root, 'graph.html'), 'utf8');
    const data = html.match(/id="neosyringe-data">([\s\S]*?)<\/script>/)?.[1] ?? '[]';
    const [{ containers: [container] }] = JSON.parse(data) as [{ containers: [PageContainer] }];
    const unhashed = (id: string) => id.replace(/_[a-f0-9]{6,}/, '');
    expect(container.nodes.map((node) => `${unhashed(node.id)}: ${node.label}`).sort()).toEqual([
      'Bus: Bus',
      'Dep: Dep',
      'Handler#1: Handler (First)',
      'Handler#2: Handler (Second)',
    ]);
    expect(container.edges.map((edge) => `${unhashed(edge.source)} -> ${unhashed(edge.target)}`).sort()).toEqual([
      'Bus -> Handler#1',
      'Bus -> Handler#2',
      'Handler#2 -> Dep',
    ]);
    expect(container.stats).toEqual({ total: 4, singleton: 4, transient: 0, factory: 1, value: 0, parent: 0 });
  });
});
