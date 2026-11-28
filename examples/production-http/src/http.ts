import type { IncomingMessage, ServerResponse } from 'node:http';
import type { ManagedScope } from './scope';

// Stub for the red run: the exact signatures of http.ts, no behaviour.

export function ownListeners(_request: IncomingMessage, _response: ServerResponse): number {
  return 0;
}

// #region scoped-http
export function scopedHttp<S extends ManagedScope>(
  _create: (request: IncomingMessage, response: ServerResponse) => S,
  _run: (request: IncomingMessage, response: ServerResponse, scope: S, signal: AbortSignal) => Promise<void>,
  _report: (error: unknown) => unknown,
): (request: IncomingMessage, response: ServerResponse) => Promise<void> {
  return (_request, response) => {
    response.statusCode = 501;
    response.end('stub');
    return Promise.resolve();
  };
}
// #endregion scoped-http
