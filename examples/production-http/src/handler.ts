import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { hasScenario, type RequestServices } from './domain';
import { reasonText, type Ports } from './ports';

// The business handler. The container build and the hand assembly both call it with the services of the request.

function bodyLength(request: IncomingMessage): Promise<number> {
  return new Promise((resolve, reject) => {
    let length = 0;
    request.on('data', (chunk: Buffer) => {
      length += chunk.length;
    });
    request.once('end', () => resolve(length));
    request.once('error', reject);
    request.once('close', () => {
      if (!request.complete) reject(new Error('request closed before its body ended'));
    });
  });
}

function send(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(body));
}

async function* chunksOf(services: RequestServices, ports: Ports, signal: AbortSignal): AsyncGenerator<string> {
  const { id } = services.request;
  try {
    for (let index = 0; index < 3; index += 1) {
      if (index === 1 && hasScenario(services.request, 'stream-pause')) await ports.holds.wait(`stream:${id}`, signal);
      if (index === 2) ports.probe.note(`stream-last:${id}:alive=${services.orders.transactionAlive}`);
      yield `chunk-${index}\n`;
    }
  } finally {
    ports.probe.note(`stream-teardown:${id}`);
  }
}

/** Streams three chunks from the scope and resolves when the pipeline has finished: the scope is closed after it. */
async function stream(response: ServerResponse, services: RequestServices, ports: Ports, signal: AbortSignal): Promise<void> {
  const { id } = services.request;
  // The handler's own view of the signal: it sees the abort while the chunks are still being written.
  const seen = (): void => ports.probe.note(`stream-aborted:${id}:${reasonText(signal.reason)}`);
  signal.addEventListener('abort', seen, { once: true });
  try {
    response.writeHead(200, { 'content-type': 'text/plain' });
    await pipeline(Readable.from(chunksOf(services, ports, signal)), response, { signal });
    ports.probe.note(`stream-finished:${id}`);
  } finally {
    signal.removeEventListener('abort', seen);
  }
}

export async function handleRequest(
  request: IncomingMessage,
  response: ServerResponse,
  services: RequestServices,
  signal: AbortSignal,
  ports: Ports,
): Promise<void> {
  const info = services.request;
  if (hasScenario(info, 'business-error')) services.orders.reject(info);
  if (hasScenario(info, 'fail-after-headers')) {
    // The answer has begun when the handler fails: the adapter can no longer send a 500, it must cut the reply.
    response.writeHead(200, { 'content-type': 'text/plain' });
    response.write('partial\n');
    throw new Error('failed after the headers');
  }
  if (hasScenario(info, 'stream') || hasScenario(info, 'stream-pause')) return stream(response, services, ports, signal);
  let bodyBytes = 0;
  if (hasScenario(info, 'post')) {
    bodyBytes = await bodyLength(request);
    // The body is over, the request is not: later async work in the handler must still see a live signal.
    await ports.holds.wait(`post:${info.id}`);
  }
  const summary = await services.orders.summary(info);
  const trace: string[] = [];
  for (const hook of services.hooks) hook.apply(trace);
  send(response, 200, {
    requestId: info.id,
    tenant: info.tenant,
    requestServiceId: summary.requestServiceId,
    appServiceId: summary.appServiceId,
    hits: summary.hits,
    auditorScope: summary.auditorScope,
    loggerScope: summary.loggerScope,
    orders: summary.orders.map((order) => order.id),
    trace,
    bodyBytes,
    aborted: signal.aborted,
  });
}
