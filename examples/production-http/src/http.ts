import type { EventEmitter } from 'node:events';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { usingScope, type ManagedScope } from './scope';

const OWN = Symbol('scopedHttp listener');

/** Marks a listener as one of `scopedHttp`, so what it leaves behind can be told from what Node or a pipeline adds. */
function own(listener: () => void): () => void {
  return Object.assign(listener, { [OWN]: true });
}

function ownOn(target: EventEmitter, event: string): number {
  return target.listeners(event).filter((listener) => OWN in listener).length;
}

/**
 * The listeners `scopedHttp` put on this request and this response and has not taken off. Zero once its callback resolved.
 * It counts only the listeners the adapter marked as its own: what Node, a body parser or a pipeline adds is not in it.
 */
export function ownListeners(request: IncomingMessage, response: ServerResponse): number {
  return ownOn(request, 'aborted') + ownOn(response, 'close');
}

// #region scoped-http
/**
 * One scope per request. `run` must finish all its work, and any streaming pipeline, before it resolves: the scope is
 * destroyed right after. The returned callback never rejects: an error goes to `report`, and a `report` that throws or
 * rejects changes neither the response nor the error the application had.
 *
 * Cancellation: `request.aborted` (the client left before the request ended) or a `close` of the response before it
 * finished. A request whose body simply ended is not a cancellation, so `close` of the request is never listened to.
 */
export function scopedHttp<S extends ManagedScope>(
  create: (request: IncomingMessage, response: ServerResponse) => S,
  run: (request: IncomingMessage, response: ServerResponse, scope: S, signal: AbortSignal) => Promise<void>,
  report: (error: unknown) => unknown,
): (request: IncomingMessage, response: ServerResponse) => Promise<void> {
  return async (request, response) => {
    const controller = new AbortController();
    const abort = own((): void => controller.abort(new Error('HTTP request aborted')));
    const closed = own((): void => {
      if (!response.writableFinished) abort();
    });
    request.once('aborted', abort);
    response.once('close', closed);
    if (request.aborted || response.destroyed) abort();
    try {
      await usingScope(() => create(request, response), (scope, signal) => run(request, response, scope, signal), controller.signal);
    } catch (error) {
      try {
        void Promise.resolve(report(error)).catch(() => {});
      } catch {
        // logging must not reject the server callback
      }
      if (!response.destroyed && !response.writableEnded) {
        if (!response.headersSent) {
          response.statusCode = 500;
          response.end('Internal Server Error');
        } else {
          response.destroy();
        }
      }
    } finally {
      request.off('aborted', abort);
      response.off('close', closed);
    }
  };
}
// #endregion scoped-http
