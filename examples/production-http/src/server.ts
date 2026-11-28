import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { ownListeners } from './http';

export type RequestHandler = (request: IncomingMessage, response: ServerResponse) => Promise<void>;

export interface DrainResult {
  /** True when every handler had finished before the deadline. */
  readonly completed: boolean;
  /** Handlers still running when the deadline passed. */
  readonly pending: number;
}

export interface RunningServer {
  readonly port: number;
  /** Handlers started and not finished yet. */
  inFlight(): number;
  /** Resolves when no handler runs: after a deadline gave up on stuck ones, it waits for them to end. */
  idle(): Promise<void>;
  /** Listeners the handlers put on a request or a response and did not take off, summed over every request served so far. */
  listeners(): number;
  /** Stops accepting, waits for the handlers, gives up at `deadline`. */
  drain(options: { deadline: AbortSignal }): Promise<DrainResult>;
}

// #region listen
export async function listen(handler: RequestHandler, options: { port?: number } = {}): Promise<RunningServer> {
  const active = new Set<Promise<void>>();
  const responses = new Set<ServerResponse>();
  let leaked = 0;
  let closing: Promise<void> | undefined;

  const serve = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    try {
      await handler(request, response);
    } catch {
      response.destroy();
    }
    leaked += ownListeners(request, response);
  };

  const server = createServer((request, response) => {
    if (closing !== undefined) {
      // A keep-alive connection can still carry a request after `close()`: it is refused, not served.
      response.statusCode = 503;
      response.setHeader('connection', 'close');
      response.end();
      return;
    }
    // A drain that starts while this response is being made tells the client not to reuse the connection (see `drain`).
    responses.add(response);
    response.once('close', () => responses.delete(response));
    const task: Promise<void> = serve(request, response).finally(() => active.delete(task));
    active.add(task);
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port ?? 0, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });
  const address = server.address();
  if (typeof address !== 'object' || address === null) throw new Error('the server has no port');

  const settled = async (): Promise<void> => {
    while (active.size > 0) await Promise.allSettled(active);
  };

  return {
    port: address.port,
    inFlight: () => active.size,
    idle: settled,
    listeners: () => leaked,
    async drain({ deadline }) {
      if (closing === undefined) {
        closing = new Promise<void>((resolve) => server.close(() => resolve()));
        server.closeIdleConnections();
        // A keep-alive client queues its next request on the connection of a response that is still being made, and the
        // server would close that connection under it. Tell it now not to reuse it. Once the headers are out they cannot say it.
        for (const response of responses) {
          if (!response.headersSent) response.setHeader('connection', 'close');
        }
      }
      let onAbort: (() => void) | undefined;
      const expired = new Promise<'deadline'>((resolve) => {
        onAbort = (): void => resolve('deadline');
        if (deadline.aborted) onAbort();
        else deadline.addEventListener('abort', onAbort, { once: true });
      });
      try {
        const outcome = active.size === 0 ? 'done' : await Promise.race([settled().then(() => 'done' as const), expired]);
        if (outcome === 'deadline') {
          const pending = active.size;
          server.closeAllConnections();
          await closing;
          return { completed: false, pending };
        }
        server.closeIdleConnections();
        if ((await Promise.race([closing.then(() => 'closed' as const), expired])) === 'deadline') {
          server.closeAllConnections();
          await closing;
        }
        return { completed: true, pending: 0 };
      } finally {
        if (onAbort !== undefined) deadline.removeEventListener('abort', onAbort);
      }
    },
  };
}
// #endregion listen
