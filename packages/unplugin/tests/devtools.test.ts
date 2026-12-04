import http from 'node:http';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDevtoolsMiddleware } from '../src/devtools';
import type { SerializableDiagnostic, SerializableGraph } from '@djodjonx/neosyringe-ui';

const stubGraph: SerializableGraph = {
  containerId: 'App',
  containerName: 'AppContainer',
  nodes: [],
  roots: [],
};

const node = {
  tokenId: 'Svc',
  lifecycle: 'singleton' as const,
  type: 'explicit' as const,
  dependencies: [],
  optionalDependencies: [],
};

function makeReq(url: string) {
  return { url } as { url: string };
}

function makeRes() {
  const res = {
    statusCode: 200,
    headers: {} as Record<string, string>,
    body: '',
    setHeader(k: string, v: string) { this.headers[k] = v; },
    end(b: string) { this.body = b; },
  };
  return res;
}

const servers: http.Server[] = [];
const dirs: string[] = [];

afterEach(async () => {
  for (const server of servers.splice(0)) {
    if (!server.listening) continue;
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function diagnostic(file: string, containerFile?: string): SerializableDiagnostic {
  return {
    severity: 'warning',
    message: 'check',
    file,
    line: 1,
    column: 1,
    type: 'note',
    ...(containerFile === undefined ? {} : { containerFile }),
  };
}

function listen(getGraphs: () => SerializableGraph[], root: string): Promise<string> {
  const middleware = createDevtoolsMiddleware(getGraphs, root);
  const server = http.createServer((req, res) => {
    middleware(req, res, () => {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'text/plain');
      res.end('next');
    });
  });
  servers.push(server);
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address === null || typeof address === 'string') {
        reject(new Error('port manquant'));
        return;
      }
      resolve(`http://127.0.0.1:${address.port}`);
    });
  });
}

describe('createDevtoolsMiddleware', () => {
  it('serves HTML at /__neosyringe/', () => {
    const middleware = createDevtoolsMiddleware(() => [stubGraph], '/devtools-root');
    const req = makeReq('/__neosyringe/');
    const res = makeRes();
    const next = vi.fn();
    middleware(req as never, res as never, next);
    expect(res.headers['Content-Type']).toContain('text/html');
    expect(res.body).toMatch(/<!DOCTYPE html>/);
    expect(next).not.toHaveBeenCalled();
  });

  it('serves JSON at /__neosyringe/data.json', () => {
    const middleware = createDevtoolsMiddleware(() => [stubGraph], '/devtools-root');
    const req = makeReq('/__neosyringe/data.json');
    const res = makeRes();
    const next = vi.fn();
    middleware(req as never, res as never, next);
    expect(res.headers['Content-Type']).toContain('application/json');
    const data = JSON.parse(res.body);
    expect(Array.isArray(data)).toBe(true);
    expect(data[0].containerId).toBe('App');
  });

  it('calls next() for unrelated paths', () => {
    const middleware = createDevtoolsMiddleware(() => [], '/devtools-root');
    const req = makeReq('/src/main.ts');
    const res = makeRes();
    const next = vi.fn();
    middleware(req as never, res as never, next);
    expect(next).toHaveBeenCalledOnce();
  });

  it('outputs are relative to root', async () => {
    const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-devtools-root-')));
    dirs.push(root);
    const abs = (...parts: string[]): string => path.join(root, ...parts);
    const first: SerializableGraph = {
      containerId: 'One',
      sourceFileName: abs('src', 'a.ts'),
      nodes: [node],
      roots: [],
      diagnostics: [diagnostic(abs('src', 'a.ts'), abs('src', 'a.ts'))],
    };
    const second: SerializableGraph = {
      containerId: 'Two',
      sourceFileName: abs('src', 'b.ts'),
      nodes: [node],
      roots: [],
      diagnostics: [diagnostic(abs('src', 'nested', 'b.ts'))],
    };
    const base = await listen(() => [first, second], root);
    const page = await fetch(`${base}/__neosyringe/`);
    const json = await fetch(`${base}/__neosyringe/data.json`);
    const pageText = await page.text();
    const jsonText = await json.text();
    const data = JSON.parse(jsonText) as SerializableGraph[];
    expect(page.headers.get('content-type')).toContain('text/html');
    expect(json.headers.get('content-type')).toContain('application/json');
    expect(pageText).not.toContain(root);
    expect(jsonText).not.toContain(root);
    expect(data.map((graph) => graph.sourceFileName)).toEqual(['src/a.ts', 'src/b.ts']);
    expect(data[0]?.diagnostics?.[0]?.file).toBe('src/a.ts');
    expect(data[0]?.diagnostics?.[0]?.containerFile).toBe('src/a.ts');
    expect(data[1]?.diagnostics?.[0]?.file).toBe('src/nested/b.ts');
    expect(data[1]?.diagnostics?.[0]?.containerFile).toBeUndefined();
    expect(pageText).toContain('"sourcePath":"src/a.ts"');
    expect(pageText).toContain('"sourcePath":"src/b.ts"');
    expect(first.sourceFileName).toBe(abs('src', 'a.ts'));
    expect(second.diagnostics?.[0]?.file).toBe(abs('src', 'nested', 'b.ts'));
  });

  it('routes ignore the query string', async () => {
    const base = await listen(() => [stubGraph], '/devtools-root');
    for (const url of ['/__neosyringe/?t=1', '/__neosyringe?t=1', '/__neosyringe/']) {
      const page = await fetch(`${base}${url}`);
      expect(page.headers.get('content-type'), url).toContain('text/html');
      expect(await page.text(), url).toContain('NeoSyringe — Dependency Graph');
    }
    for (const url of ['/__neosyringe/data.json?t=1', '/__neosyringe/data.json']) {
      const json = await fetch(`${base}${url}`);
      expect(json.headers.get('content-type'), url).toContain('application/json');
      const parsed: unknown = JSON.parse(await json.text());
      expect(Array.isArray(parsed), url).toBe(true);
    }
    const other = await fetch(`${base}/__neosyringe/other`);
    expect(other.status).toBe(404);
    expect(await other.text()).toBe('next');
  });

  it('an unrelated request does not read the graphs', async () => {
    let reads = 0;
    const getGraphs = (): SerializableGraph[] => {
      reads += 1;
      return [stubGraph];
    };
    const base = await listen(getGraphs, '/devtools-root');
    const moduleResponse = await fetch(`${base}/src/main.ts`);
    expect(moduleResponse.status).toBe(404);
    expect(await moduleResponse.text()).toBe('next');
    const other = await fetch(`${base}/__neosyringe/other`);
    expect(other.status).toBe(404);
    expect(await other.text()).toBe('next');
    expect(reads).toBe(0);
    const json = await fetch(`${base}/__neosyringe/data.json`);
    expect(json.headers.get('content-type')).toContain('application/json');
    expect(reads).toBe(1);
  });
});
