import { request as httpRequest, type Agent, type IncomingHttpHeaders } from 'node:http';
import { setImmediate as nextTurn } from 'node:timers/promises';
import type * as Entry from '../../../examples/production-http/src/entry';
import {
  buildPilotBundle,
  disposePilotBuilds as disposeBuilds,
  loadPilotBundle,
  type PilotBundle,
} from '../../bench/lib/pilot-build.mjs';

// Builds the pilot of examples/production-http with the real esbuild plugin (production mode, strict validation, see
// tests/bench/lib/pilot-build.mjs) and loads the bundle. Every load is a fresh copy of the module: the containers of the
// pilot are module-level and one pilot owns them. Needs a fresh `pnpm build` (packages/unplugin/dist).

export type PilotModule = typeof Entry;

export type { PilotBundle } from '../../bench/lib/pilot-build.mjs';

export interface PilotBuildOptions {
  readonly observation: boolean;
}

const bundles = new Map<boolean, Promise<PilotBundle>>();

/** The bundle of the pilot, built once per observation flag. */
export function buildPilot(options: PilotBuildOptions): Promise<PilotBundle> {
  const known = bundles.get(options.observation);
  if (known !== undefined) return known;
  const pending = buildPilotBundle(options);
  bundles.set(options.observation, pending);
  return pending;
}

/** A fresh copy of the pilot module: its containers, probe and holds are new. Load it, start one pilot, shut it down. */
export async function loadPilot(options: PilotBuildOptions): Promise<PilotModule> {
  const { code } = await buildPilot(options);
  const loaded: unknown = loadPilotBundle(code);
  return loaded as PilotModule;
}

export function disposePilotBuilds(): void {
  disposeBuilds();
  bundles.clear();
}

export interface Reply {
  readonly status: number;
  readonly headers: IncomingHttpHeaders;
  readonly body: string;
}

export interface RequestSpec {
  readonly path?: string;
  readonly method?: string;
  readonly headers?: Record<string, string>;
  readonly body?: string;
  /** A pooled agent: the request then keeps its connection alive like a client with a pool. Absent: one connection, closed after. */
  readonly agent?: Agent;
}

export interface OpenRequest {
  /** The reply, or the error the client got (a reset after `abort()`). It never rejects. */
  readonly done: Promise<Reply | Error>;
  /** The first chunk of the body, once it arrived. */
  readonly firstChunk: Promise<string>;
  /** Destroys the client socket: the server sees a disconnect. */
  abort(): void;
}

/** One request on its own connection, or on the connection of `spec.agent`. */
export function open(port: number, spec: RequestSpec = {}): OpenRequest {
  let resolveChunk: (chunk: string) => void = () => {};
  const firstChunk = new Promise<string>((resolve) => {
    resolveChunk = resolve;
  });
  const request = httpRequest({
    host: '127.0.0.1',
    port,
    path: spec.path ?? '/',
    method: spec.method ?? 'GET',
    headers: spec.agent === undefined ? { connection: 'close', ...spec.headers } : { ...spec.headers },
    agent: spec.agent ?? false,
  });
  const done = new Promise<Reply | Error>((resolve) => {
    request.once('error', (error) => resolve(error));
    request.once('response', (response) => {
      const chunks: Buffer[] = [];
      response.on('data', (chunk: Buffer) => {
        if (chunks.length === 0) resolveChunk(chunk.toString('utf8'));
        chunks.push(chunk);
      });
      response.once('end', () => resolve({
        status: response.statusCode ?? 0,
        headers: response.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      }));
      response.once('error', (error) => resolve(error));
      response.once('aborted', () => resolve(new Error('response aborted')));
    });
  });
  request.end(spec.body);
  return { done, firstChunk, abort: () => (request.socket === null ? request.destroy() : request.socket.resetAndDestroy()) };
}

/** A request that must get a reply. */
export async function send(port: number, spec: RequestSpec = {}): Promise<Reply> {
  const outcome = await open(port, spec).done;
  if (outcome instanceof Error) throw outcome;
  return outcome;
}

/** What the handlers report: every error, in order, and a promise for the next one. */
export function reports(): { readonly errors: unknown[]; report: (error: unknown) => void; reported: (count: number) => Promise<void> } {
  const errors: unknown[] = [];
  const waiting: { count: number; wake: () => void }[] = [];
  return {
    errors,
    report(error) {
      errors.push(error);
      for (const entry of waiting.filter((candidate) => candidate.count <= errors.length)) entry.wake();
    },
    reported(count) {
      if (errors.length >= count) return Promise.resolve();
      return new Promise((resolve) => {
        waiting.push({ count, wake: resolve });
      });
    },
  };
}

export function requestHeaders(id: string, tenant: string, scenario = 'ok'): Record<string, string> {
  return { 'x-request-id': id, 'x-tenant': tenant, 'x-scenario': scenario };
}

/** A promise for a signal that stays open: the drain of a test that does not want a deadline. */
export function noDeadline(): AbortSignal {
  return new AbortController().signal;
}

/**
 * Yields to the event loop `count` times. It is the bound of a wait for something that must NOT happen (the wait ends as soon
 * as the event it races against does); it never orders two events, and it reads no clock.
 */
export async function turns(count = 500): Promise<'turns'> {
  for (let turn = 0; turn < count; turn += 1) await nextTurn();
  return 'turns';
}
