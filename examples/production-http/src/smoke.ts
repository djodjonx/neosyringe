import { request as httpRequest } from 'node:http';
import { start, startManual, type ServingPilot } from './app';

// A scripted run of the pilot, once with the container and once by hand, with the same requests. `run()` returns what the
// two did: the replies, the errors the handlers reported and the resources that were built and closed. The answer is
// compared with tests/e2e/fixtures/production-http.expected.json by the tests and by scripts/ci/consumer-dist.mjs.

interface Reply {
  readonly status: number;
  readonly body: string;
}

function call(port: number, headers: Record<string, string>): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const request = httpRequest({ host: '127.0.0.1', port, headers: { connection: 'close', ...headers }, agent: false }, (response) => {
      const chunks: Buffer[] = [];
      response.on('data', (chunk: Buffer) => chunks.push(chunk));
      response.once('end', () => resolve({ status: response.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }));
      response.once('error', reject);
    });
    request.once('error', reject);
    request.end();
  });
}

/** An error as a string that does not depend on the messages of the aggregates a container writes. */
function describe(error: unknown): string {
  if (error instanceof AggregateError) return `AggregateError[${error.errors.map(describe).join(', ')}]`;
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  return String(error);
}

const SCRIPT: readonly (readonly [id: string, tenant: string, scenario: string])[] = [
  ['r1', 'acme', 'ok'],
  ['r2', 'globex', 'ok'],
  ['r3', 'acme', 'business-error'],
  ['r4', 'globex', 'init-fail'],
  ['r5', 'acme', 'cleanup-fail'],
  ['r6', 'globex', 'stream'],
  ['r7', 'acme', 'business-error,cleanup-fail'],
];

async function scripted(pilot: ServingPilot, reported: unknown[]): Promise<unknown> {
  const replies: unknown[] = [];
  for (const [id, tenant, scenario] of SCRIPT) {
    const reply = await call(pilot.port, { 'x-request-id': id, 'x-tenant': tenant, 'x-scenario': scenario });
    // The handler is over when its scope is closed and its error, if any, reported.
    await pilot.idle();
    const json = reply.body.startsWith('{') ? JSON.parse(reply.body) as Record<string, unknown> : undefined;
    replies.push(json === undefined ? { id, status: reply.status, body: reply.body } : {
      id,
      status: reply.status,
      tenant: json.tenant,
      requestServiceId: json.requestServiceId,
      appServiceId: json.appServiceId,
      hits: json.hits,
      auditorScope: json.auditorScope,
      loggerScope: json.loggerScope,
      trace: json.trace,
    });
  }
  const drained = await pilot.shutdown({ deadline: new AbortController().signal });
  const { probe } = pilot.ports;
  return {
    replies,
    reported: reported.map(describe),
    drained,
    listeners: pilot.listeners(),
    resources: {
      txBuilt: probe.get('txBuilt'),
      txDisposed: probe.get('txDisposed'),
      borrowedBuilt: probe.get('borrowedBuilt'),
      borrowedDisposed: probe.get('borrowedDisposed'),
      poolBuilt: probe.get('poolBuilt'),
      poolDisposed: probe.get('poolDisposed'),
    },
  };
}

export async function run(): Promise<unknown> {
  const diErrors: unknown[] = [];
  const di = await scripted(await start({ report: (error) => diErrors.push(error) }), diErrors);
  const manualErrors: unknown[] = [];
  const manual = await scripted(await startManual({ report: (error) => manualErrors.push(error) }), manualErrors);
  return { di, manual, same: JSON.stringify(di) === JSON.stringify(manual) };
}
