import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';

// Stub for the red run: the exact signatures of server.ts. It serves, it tracks nothing and its drain waits for nothing.

export type RequestHandler = (request: IncomingMessage, response: ServerResponse) => Promise<void>;

export interface DrainResult {
  readonly completed: boolean;
  readonly pending: number;
}

export interface RunningServer {
  readonly port: number;
  inFlight(): number;
  idle(): Promise<void>;
  listeners(): number;
  drain(options: { deadline: AbortSignal }): Promise<DrainResult>;
}

// #region listen
export async function listen(handler: RequestHandler, options: { port?: number } = {}): Promise<RunningServer> {
  const server = createServer((request, response) => {
    void handler(request, response);
  });
  await new Promise<void>((resolve) => {
    server.listen(options.port ?? 0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  if (typeof address !== 'object' || address === null) throw new Error('the server has no port');
  return {
    port: address.port,
    inFlight: () => 0,
    idle: () => Promise.resolve(),
    listeners: () => 0,
    drain() {
      server.close();
      server.closeAllConnections();
      return Promise.resolve({ completed: true, pending: 0 });
    },
  };
}
// #endregion listen
