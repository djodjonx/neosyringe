import { spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { proseLines } from '../../../scripts/docs/prose-words.mjs';

// The settings of the docs (#587), read from the pages: tests/ci/docs-settings.test.ts runs them, and
// tests/ci/editor-docs.test.ts checks the sentences of the editor page.

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const EDITOR_PAGE = 'docs/tools/editor.md';
export const HOW_IT_WORKS_PAGE = 'docs/guide/how-it-works.md';
const TRANSFORMER = '@djodjonx/neosyringe-plugin/transformer';

export function readPage(file: string): string {
  return readFileSync(path.join(ROOT, file), 'utf8');
}

/** The sentences of the prose of a page: one ends at a period followed by a space or by the end of its line. */
export function sentencesOf(markdown: string): string[] {
  return proseLines(markdown).flatMap(({ text }) => text.split(/(?<=\.)(?:\s+|$)/)).filter((sentence) => sentence !== '');
}

/** The sentences that say where the plugin entry goes when the root config only lists `references`. */
export function referencesSentences(markdown: string): string[] {
  return sentencesOf(markdown).filter((sentence) => ['`references`', 'React', 'Vue'].every((word) => sentence.includes(word)));
}

/** True when the page says that the `debug` entry needs the Node types, both the package and the entry of `types`. */
export function statesNodeTypes(markdown: string): boolean {
  return sentencesOf(markdown).some((sentence) => ['`debug`', '`@types/node`', '`node`', '`compilerOptions.types`'].every((word) => sentence.includes(word)));
}

/** The `lua` blocks of the Neovim item of the editor page: up to the next item or heading. */
export function neovimBlocks(markdown: string): string[] {
  const item = /^- \*\*Neovim\*\*[\s\S]*?(?=^- \*\*|^## |(?![\s\S]))/m.exec(markdown)?.[0] ?? '';
  return [...item.matchAll(/```lua\n([\s\S]*?)```/g)].map((match) => (match[1] ?? '').trim());
}

/** The `init_options` a `lua` block gives the server: its plugins by name, `{}` when it sets none. */
export function initOptionsOf(lua: string): Record<string, unknown> {
  if (!lua.includes('init_options')) return {};
  const plugins = [...lua.matchAll(/\bname\s*=\s*["']([^"']+)["']/g)].map((match) => ({ name: match[1] }));
  if (plugins.length === 0 || /\blocation\s*=/.test(lua)) throw new Error(`init_options this test cannot read:\n${lua}`);
  return { plugins };
}

/** `compilerOptions.plugins` of the one `json` block of the editor page that sets it. */
export function editorPlugins(markdown: string): unknown[] {
  const found = [...markdown.matchAll(/```json\n([\s\S]*?)```/g)]
    .map((match) => (JSON.parse(match[1] ?? '{}') as { compilerOptions?: { plugins?: unknown[] } }).compilerOptions?.plugins)
    .filter((plugins) => plugins !== undefined);
  if (found.length !== 1) throw new Error(`${found.length} json blocks set compilerOptions.plugins`);
  return found[0] ?? [];
}

export interface Entry {
  file: string;
  value: Record<string, unknown>;
}

/** The tracked pages that show settings. */
export function settingPages(): string[] {
  const listed = spawnSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  if (listed.status !== 0) throw new Error(`git ls-files\n${listed.stderr}`);
  return listed.stdout.split('\0').filter((file) => /^(docs\/.*|README|packages\/[^/]+\/README|packages\/neosyringe\/USAGE|examples\/(.*\/)?README)\.md$/.test(file));
}

/** Every entry of the pages whose `transform` is ours, in a code block or in inline code. */
export function transformerEntries(): Entry[] {
  return settingPages().flatMap((file) => {
    const text = readPage(file);
    const objects = [...text.matchAll(/\{[^{}]*\}/g)].map((match) => match[0]).filter((object) => /"transform"\s*:/.test(object) && object.includes(TRANSFORMER));
    const mentions = text.match(new RegExp(`transform["']?\\s*:\\s*["']${TRANSFORMER}`, 'g'))?.length ?? 0;
    if (mentions !== objects.length) throw new Error(`${file}: ${mentions} transformer entries, ${objects.length} read`);
    return objects.map((object) => ({ file, value: JSON.parse(object) as Record<string, unknown> }));
  });
}

export interface Diagnostic {
  message: string;
  code?: number | string;
}

interface Message {
  id?: number;
  method?: string;
  params?: { uri?: string; diagnostics?: Diagnostic[] };
  result?: unknown;
  error?: { message: string };
}

export interface LanguageServer {
  /** The answer of `initialize`: its `error` when the server refuses the options. */
  initialize(initializationOptions: Record<string, unknown>): Promise<Message>;
  /** Opens `file` and returns the first published list of its diagnostics that holds `expected`. */
  diagnosticsOf(file: string, expected: (diagnostic: Diagnostic) => boolean): Promise<Diagnostic[]>;
  close(): void;
}

/** `typescript-language-server --stdio` on `project`, what the `ts_ls` configuration of nvim-lspconfig starts. */
export function startLanguageServer(project: string, waitMs = 60_000): LanguageServer {
  const bin = path.join(ROOT, 'node_modules/typescript-language-server/lib/cli.mjs');
  const server = spawn(process.execPath, [bin, '--stdio'], { cwd: project, stdio: ['pipe', 'pipe', 'pipe'] });
  const received: Message[] = [];
  const waiting = new Set<() => void>();
  let buffer = Buffer.alloc(0);
  let log = '';
  let exited = false;

  const send = (message: Record<string, unknown>): void => {
    const body = JSON.stringify({ jsonrpc: '2.0', ...message });
    server.stdin.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);
  };
  server.stderr.on('data', (chunk: Buffer) => { log += chunk.toString('utf8'); });
  server.on('exit', () => {
    exited = true;
    for (const wake of waiting) wake();
  });
  server.stdout.on('data', (chunk: Buffer) => {
    buffer = Buffer.concat([buffer, chunk]);
    for (;;) {
      const header = buffer.indexOf('\r\n\r\n');
      if (header === -1) return;
      const length = Number(/Content-Length: (\d+)/i.exec(buffer.subarray(0, header).toString('utf8'))?.[1]);
      if (buffer.length < header + 4 + length) return;
      const message = JSON.parse(buffer.subarray(header + 4, header + 4 + length).toString('utf8')) as Message;
      buffer = buffer.subarray(header + 4 + length);
      if (message.method !== undefined && message.id !== undefined) send({ id: message.id, result: null });
      else received.push(message);
      for (const wake of waiting) wake();
    }
  });

  const next = (matches: (message: Message) => boolean, what: string): Promise<Message> =>
    new Promise((resolve, reject) => {
      const done = (): void => {
        clearTimeout(timer);
        waiting.delete(check);
      };
      const fail = (reason: string): void => {
        done();
        reject(new Error(`${reason} waiting for ${what}\n${JSON.stringify(received)}\n${log}`));
      };
      const check = (): void => {
        const found = received.find(matches);
        if (found !== undefined) {
          done();
          resolve(found);
        } else if (exited) fail('the server exited');
      };
      const timer = setTimeout(() => fail(`nothing after ${waitMs} ms`), waitMs);
      waiting.add(check);
      check();
    });

  return {
    async initialize(initializationOptions) {
      send({
        id: 1,
        method: 'initialize',
        params: { processId: process.pid, rootUri: pathToFileURL(project).href, capabilities: { textDocument: { publishDiagnostics: { relatedInformation: true } } }, initializationOptions },
      });
      const answer = await next((message) => message.id === 1, 'initialize');
      if (answer.error === undefined) send({ method: 'initialized', params: {} });
      return answer;
    },
    async diagnosticsOf(file, expected) {
      const uri = pathToFileURL(path.join(project, file)).href;
      send({ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'typescript', version: 1, text: readFileSync(path.join(project, file), 'utf8') } } });
      const published = await next(
        (message) => message.method === 'textDocument/publishDiagnostics' && message.params?.uri === uri && (message.params.diagnostics ?? []).some(expected),
        `a diagnostic of ${file}`,
      );
      return published.params?.diagnostics ?? [];
    },
    close() {
      server.kill('SIGKILL');
    },
  };
}
