import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// The Mermaid command of docs/tools/graph.md writes a Markdown file: every diagram in it is a ```mermaid block that the
// parser of the mermaid package accepts. Needs a fresh `pnpm build`.

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const cli = path.join(repoRoot, 'packages/cli/dist/index.mjs');
let scratch: string[] = [];

afterAll(() => {
  for (const dir of scratch) rmSync(dir, { recursive: true, force: true });
  scratch = [];
});

const SOURCE = `import { defineBuilderConfig, useInterface, useProperty } from '@djodjonx/neosyringe';
export interface HttpClient { get(): string }
export class FetchClient implements HttpClient { get(): string { return 'ok'; } }
export class Api { constructor(readonly http: HttpClient, readonly url: string) {} }
export const appContainer = defineBuilderConfig({
  name: 'App',
  injections: [
    { token: useInterface<HttpClient>(), provider: FetchClient },
    { token: useProperty(Api, 'url'), useFactory: true, dependencies: [], provider: () => '/api' },
    { token: Api },
  ],
});
export class Clock {}
export const unnamed = defineBuilderConfig({ injections: [{ token: Clock, lifecycle: 'transient' }] });
`;

const MULTI = `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
export class Dep {}
export interface Handler { handle(): void }
export interface Bus { size: number }
export interface Flag { on: boolean }
export class First implements Handler { handle(): void {} }
export class Second implements Handler { constructor(readonly dep: Dep) {} handle(): void {} }
export const appContainer = defineBuilderConfig({
  name: 'App',
  injections: [
    { token: Dep },
    { token: useInterface<Handler>(), provider: First, multi: true },
    { token: useInterface<Handler>(), provider: Second, multi: true },
    { token: useInterface<Bus>(), useFactory: true, dependencies: [useInterface<Handler>()], provider: (handlers: Handler[]) => ({ size: handlers.length }) },
    { token: useInterface<Flag>(), useValue: { on: true }, multi: true },
  ],
});
`;

/** A project holding \`source\`, and the command of the page run in it by a shell. */
function followPage(source: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'mermaid-markdown-'));
  scratch.push(dir);
  mkdirSync(path.join(dir, 'src'));
  mkdirSync(path.join(dir, 'docs'));
  writeFileSync(path.join(dir, 'src/container.ts'), source);
  const runtime = path.join(repoRoot, 'packages/neosyringe').replace(/\\/g, '/');
  writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify({
    compilerOptions: { strict: true, target: 'ES2022', module: 'ESNext', moduleResolution: 'bundler', noEmit: true, skipLibCheck: true, types: [], paths: { '@djodjonx/neosyringe': [runtime] } },
    include: ['src'],
  }));
  const page = readFileSync(path.join(repoRoot, 'docs/tools/graph.md'), 'utf8');
  const [, args = '', file = ''] = /^neosyringe-check (--mermaid) >>? (\S+)$/m.exec(page) ?? [];
  expect(args, 'the page shows the command').toBe('--mermaid');
  const ran = spawnSync(process.execPath, [cli, args], { cwd: dir, encoding: 'utf8' });
  expect(ran.status, ran.stderr).toBe(0);
  writeFileSync(path.join(dir, file), ran.stdout);
  return readFileSync(path.join(dir, file), 'utf8');
}

interface FlowDb { getVertices(): Map<string, { text?: string }>; getEdges(): { start: string; end: string }[] }

// Loaded here, and the CLI runs in `beforeAll`: the test only reads the diagrams. With both in it, the test passed its
// 5 s on Windows. With the CLI run still in it, it took 3963 ms of the 5 s there.
// The one-box diagram loads the flowchart parser, which mermaid imports at its first use.
// mermaid cleans labels with DOMPurify, which needs a browser. Labels are read as they are here: the parser is the real one.
const fromMermaid = createRequire(createRequire(import.meta.url).resolve('mermaid'));
const purify = path.join(path.dirname(fromMermaid.resolve('dompurify')), 'purify.es.mjs');
const { default: DOMPurify } = (await import(pathToFileURL(purify).href)) as { default: { addHook?: unknown; sanitize?: unknown } };
Object.assign(DOMPurify, { addHook: () => {}, sanitize: (label: string) => label });
const { default: mermaid } = await import('mermaid');
await mermaid.parse('flowchart TD\n  box');

/** The names in the boxes and the arrows between them, as the mermaid package reads the text. */
async function readDiagram(text: string): Promise<{ boxes: string[]; arrows: string[] }> {
  // `parse` throws on a text the package refuses.
  await mermaid.parse(text);
  const diagram = await mermaid.mermaidAPI.getDiagramFromText(text);
  const db = diagram.db as unknown as FlowDb;
  const box = (id: string): string => (db.getVertices().get(id)?.text ?? id).split(/\\n|<br\s*\/?>/)[0] ?? id;
  return {
    boxes: [...db.getVertices().keys()].map(box).sort(),
    arrows: db.getEdges().map(({ start, end }) => `${box(start)} -> ${box(end)}`).sort(),
  };
}

describe('neosyringe-check --mermaid', () => {
  let markdown = '';

  beforeAll(() => {
    markdown = followPage(SOURCE);
  });

  it('writes Markdown whose diagrams the mermaid package reads', async () => {
    const blocks = [...markdown.matchAll(/^```mermaid\n([\s\S]*?)^```$/gm)].map((match) => match[1] ?? '');
    expect(blocks, markdown).toHaveLength(2);
    expect(await readDiagram(blocks[0]!)).toEqual({
      boxes: ['Api', 'Api.url', 'HttpClient'],
      arrows: ['Api -> Api.url', 'Api -> HttpClient'],
    });
    // A diagram outside a block is text on GitHub: nothing is left but the titles, which name each container.
    const rest = markdown.replace(/^```mermaid\n[\s\S]*?^```$/gm, '').split('\n').filter((line) => line !== '' && line !== '---');
    expect(rest).toEqual(['## App', '## unnamed']);
  });
});

describe('neosyringe-check --mermaid with multi registrations', () => {
  let markdown = '';

  beforeAll(() => {
    markdown = followPage(MULTI);
  });

  it('the mermaid package reads the boxes and edges of a multi token', async () => {
    const [, diagram = ''] = /^```mermaid\n([\s\S]*?)^```$/m.exec(markdown) ?? [];
    expect(await readDiagram(diagram)).toEqual({
      boxes: ['Bus', 'Dep', 'Flag #1', 'Handler (First)', 'Handler (Second)'],
      arrows: ['Bus -> Handler (First)', 'Bus -> Handler (Second)', 'Handler (Second) -> Dep'],
    });
  });
});

const GENERIC = `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
export interface Order {}
export interface Repo<T> { get(): T }
export class Orders implements Repo<Order> { get(): Order { return {}; } }
export class Single implements Repo<'a'> { get(): 'a' { return 'a'; } }
export class Double implements Repo<"b"> { get(): "b" { return "b"; } }
export class Shop { constructor(readonly absent?: Repo<"c">) {} }
export const appContainer = defineBuilderConfig({
  name: 'App',
  injections: [
    { token: useInterface<Repo<Order>>(), provider: Orders },
    { token: useInterface<Repo<'a'>>(), provider: Single },
    { token: useInterface<Repo<"b">>(), provider: Double },
    { token: Shop },
  ],
});
`;

/** The text of a label as mermaid draws it: the parser holds each entity code under placeholders until then. */
const decoded = (held: string): string => held
  .replace(/ﬂ°°(\d+)¶ß/g, (_, code: string) => String.fromCharCode(Number(code)))
  .replace(/ﬂ°(lt|gt|quot)¶ß/g, (_, name: 'lt' | 'gt' | 'quot') => ({ lt: '<', gt: '>', quot: '"' })[name]);

describe('neosyringe-check --mermaid with type arguments', () => {
  let markdown = '';

  beforeAll(() => {
    markdown = followPage(GENERIC);
  });

  it('the mermaid package draws a type argument whole', async () => {
    const [, diagram = ''] = /^```mermaid\n([\s\S]*?)^```$/m.exec(markdown) ?? [];
    const { boxes } = await readDiagram(diagram);

    // A raw `<` or `>` is a lost HTML tag in the drawn page, and a raw `"` ends the text.
    expect(boxes.filter((box) => /[<>"]/.test(box))).toEqual([]);
    expect(boxes.map(decoded).sort()).toEqual(['Repo<"b">', 'Repo<"c">', "Repo<'a'>", 'Repo<Order>', 'Shop']);
  });
});
