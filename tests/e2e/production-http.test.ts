import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { Agent } from 'node:http';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  buildPilot,
  disposePilotBuilds,
  loadPilot,
  noDeadline,
  open,
  reports,
  requestHeaders,
  send,
  turns,
  type OpenRequest,
  type PilotModule,
  type Reply,
} from './helpers/pilot-http';

// Topic 12: the request-scope pilot of examples/production-http, built by the real plugin and run on a real Node HTTP server
// on port 0. Needs a fresh `pnpm build`. No timer orders an event: a request waits on a hold the test opens, and the test
// waits on the probe. Each test starts one pilot and shuts it down in `finally`.

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

type Pilot = Awaited<ReturnType<PilotModule['start']>>;

interface Context {
  readonly entry: PilotModule;
  readonly pilot: Pilot;
  readonly seen: ReturnType<typeof reports>;
  readonly events: unknown[];
}

interface PilotSetup {
  readonly observation?: boolean;
  /** Where the observation events go. Absent: the pilot is started without observation. */
  readonly channel?: { publish(message: unknown): void };
  readonly report?: (error: unknown) => unknown;
}

async function withPilot(setup: PilotSetup, body: (context: Context) => Promise<void>): Promise<void> {
  const entry = await loadPilot({ observation: setup.observation ?? false });
  const seen = reports();
  const events: unknown[] = [];
  const pilot = await entry.start({
    report: setup.report ?? seen.report,
    observation: setup.channel,
  });
  try {
    await body({ entry, pilot, seen, events });
  } finally {
    // A request still held by a failed assertion must not hang the teardown: let it go and wait for it.
    pilot.ports.holds.releaseAll();
    await pilot.idle();
    const expired = new AbortController();
    expired.abort();
    await pilot.shutdown({ deadline: expired.signal });
  }
}

function recorder(): { events: unknown[]; channel: { publish(message: unknown): void } } {
  const events: unknown[] = [];
  return { events, channel: { publish: (message) => events.push(message) } };
}

function json(reply: Reply): Record<string, unknown> {
  try {
    return JSON.parse(reply.body) as Record<string, unknown>;
  } catch {
    return { unparsable: reply.body };
  }
}

/** Waits until a handler is blocked on `name`; fails at once if the request ended instead, so a wrong build never waits. */
async function blockedOn(pilot: Pilot, name: string, call: OpenRequest): Promise<void> {
  await Promise.race([
    pilot.ports.holds.whenWaiting(name),
    call.done.then((outcome) => expect.fail(`the request ended before it blocked on ${name}: ${outcome instanceof Error ? outcome.message : outcome.status}`)),
  ]);
}

interface Deferred {
  readonly promise: Promise<void>;
  open(): void;
}

function deferred(): Deferred {
  let open = (): void => {};
  const promise = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { promise, open };
}

function count(events: readonly string[], event: string): number {
  return events.filter((candidate) => candidate === event).length;
}

function errorCode(error: unknown): unknown {
  return error instanceof Error ? Reflect.get(error, 'code') : undefined;
}

afterAll(disposePilotBuilds);

describe('T12 production-http: the container pilot', () => {
  it('T12-P1 1000 interleaved requests keep tenant, request services and the app service apart', async () => {
    await withPilot({}, async ({ pilot }) => {
      const { holds } = pilot.ports;
      const bodies: { id: string; tenant: string; body: Record<string, unknown> }[] = [];
      for (let wave = 0; wave < 20; wave += 1) {
        const batch = Array.from({ length: 50 }, (_, index) => {
          const number = wave * 50 + index;
          const id = `r${number}`;
          const tenant = `t${number % 7}`;
          return { id, tenant, call: open(pilot.port, { headers: requestHeaders(id, tenant, 'hold-honour') }) };
        });
        // All 50 are inside `initialize` at once, then they finish in reverse order of arrival.
        await Promise.all(batch.map((item) => blockedOn(pilot, `init:${item.id}`, item.call)));
        for (const item of [...batch].reverse()) holds.release(`init:${item.id}`);
        for (const item of batch) {
          const reply = await item.call.done;
          if (reply instanceof Error) throw reply;
          expect(reply.status).toBe(200);
          bodies.push({ id: item.id, tenant: item.tenant, body: json(reply) });
        }
      }
      expect(bodies).toHaveLength(1000);
      expect(bodies.filter((item) => item.body.tenant !== item.tenant || item.body.requestId !== item.id)).toEqual([]);
      expect(bodies.filter((item) => item.body.loggerScope !== `request:${item.tenant}/${item.id}`)).toEqual([]);
      // `tenant` and `requestId` above are echoed from the request; the orders are read by the transaction the scope built from
      // the request it was bound to, so they come from the container.
      expect(bodies.filter((item) => JSON.stringify(item.body.orders) !== JSON.stringify([`${item.tenant}-1`, `${item.tenant}-2`]))).toEqual([]);
      expect(new Set(bodies.map((item) => item.body.requestServiceId)).size).toBe(1000);
      expect(new Set(bodies.map((item) => item.body.appServiceId))).toEqual(new Set([1]));
      expect(new Set(bodies.map((item) => item.body.hits)).size).toBe(1000);
      expect(new Set(bodies.map((item) => item.body.auditorScope))).toEqual(new Set(['app']));
      expect(pilot.ports.probe.get('txBuilt')).toBe(1000);
      expect(pilot.ports.probe.get('txDisposed')).toBe(1000);
    });
  }, 120_000);

  it('T12-P2 a successful request closes its scope once, after the handler', async () => {
    const watch = recorder();
    await withPilot({ observation: true, channel: watch.channel }, async ({ pilot, seen }) => {
      const { probe } = pilot.ports;
      const reply = await send(pilot.port, { headers: requestHeaders('ok1', 'acme') });
      expect(reply.status).toBe(200);
      expect(json(reply).tenant).toBe('acme');
      await pilot.idle();
      expect(count(probe.events, 'destroy:start:ok1')).toBe(1);
      expect(count(probe.events, 'destroy:end:ok1')).toBe(1);
      expect(count(probe.events, 'tx-dispose:ok1')).toBe(1);
      expect(probe.events.indexOf('tx-built:ok1')).toBeLessThan(probe.events.indexOf('destroy:start:ok1'));
      expect(probe.events.indexOf('destroy:start:ok1')).toBeLessThan(probe.events.indexOf('tx-dispose:ok1'));
      expect(seen.errors).toEqual([]);
      expect(pilot.activeScopes()).toBe(0);
    });
  });

  it('T12-P3 a business error is reported once, as it was thrown, with one 500 and a closed scope', async () => {
    await withPilot({}, async ({ entry, pilot, seen }) => {
      const { probe } = pilot.ports;
      const reply = await send(pilot.port, { headers: requestHeaders('bad1', 'acme', 'business-error') });
      expect(reply.status).toBe(500);
      expect(reply.body).toBe('Internal Server Error');
      await pilot.idle();
      expect(seen.errors).toHaveLength(1);
      const [error] = seen.errors;
      expect(error).toBeInstanceOf(entry.BusinessError);
      expect(error instanceof Error ? error.message : '').toBe('order rejected for acme');
      expect(errorCode(error)).toBe('ORDER_REJECTED');
      expect(count(probe.events, 'tx-dispose:bad1')).toBe(1);
      expect(count(probe.events, 'destroy:end:bad1')).toBe(1);
      // The server is still serving: nothing threw out of a callback.
      expect((await send(pilot.port, { headers: requestHeaders('ok2', 'acme') })).status).toBe(200);
    });
  });

  it('T12-P4 a failed initialize still destroys the scope, reports the error and answers 500', async () => {
    await withPilot({}, async ({ pilot, seen }) => {
      const { probe } = pilot.ports;
      const reply = await send(pilot.port, { headers: requestHeaders('init1', 'acme', 'init-fail') });
      expect(reply.status).toBe(500);
      await pilot.idle();
      expect(seen.errors).toHaveLength(1);
      expect(seen.errors[0] instanceof Error ? seen.errors[0].message : '').toBe('initialize failed');
      expect(count(probe.events, 'destroy:start:init1')).toBe(1);
      expect(count(probe.events, 'destroy:end:init1')).toBe(1);
      expect(probe.get('txBuilt')).toBe(0);
    });
  });

  it('T12-P5 a cleanup failure alone is rethrown; work and cleanup failing together is an AggregateError caused by the work error', async () => {
    await withPilot({}, async ({ entry, pilot, seen }) => {
      const { probe } = pilot.ports;
      const cleanupOnly = await send(pilot.port, { headers: requestHeaders('c1', 'acme', 'cleanup-fail') });
      // The answer was complete before the scope closed: only the report knows.
      expect(cleanupOnly.status).toBe(200);
      await seen.reported(1);
      const alone = seen.errors[0];
      expect(alone).toBeInstanceOf(AggregateError);
      expect(alone instanceof Error ? alone.message : '').not.toBe('request and cleanup failed');
      expect(alone instanceof AggregateError ? alone.errors.map((item) => (item instanceof Error ? item.message : item)) : []).toEqual(['cleanup failed']);

      const both = await send(pilot.port, { headers: requestHeaders('c2', 'acme', 'business-error,cleanup-fail') });
      expect(both.status).toBe(500);
      await seen.reported(2);
      const combined = seen.errors[1];
      expect(combined).toBeInstanceOf(AggregateError);
      if (!(combined instanceof AggregateError)) throw new Error('expected an AggregateError');
      expect(combined.message).toBe('request and cleanup failed');
      expect(combined.cause).toBeInstanceOf(entry.BusinessError);
      expect(combined.errors[0]).toBe(combined.cause);
      expect(combined.errors[1]).toBeInstanceOf(AggregateError);
      expect(count(probe.events, 'tx-dispose:c2')).toBe(1);
    });
  });

  it('T12-P5b a background task owns its scope: it answers its value, rethrows a cleanup failure and wraps a work failure', async () => {
    await withPilot({}, async ({ entry, pilot }) => {
      const { probe } = pilot.ports;
      const task = (id: string, scenario: string) => ({ id, tenant: 'acme', scenario });

      const value = await pilot.runBackground(task('bg1', 'ok'), (services) => services.orders.summary(task('bg1', 'ok')));
      expect(value?.orders).toHaveLength(2);
      expect(count(probe.events, 'tx-dispose:bg1')).toBe(1);

      const cleanup = await pilot.runBackground(task('bg2', 'cleanup-fail'), () => 'done').then(
        () => undefined,
        (error: unknown) => error,
      );
      expect(cleanup).toBeInstanceOf(AggregateError);
      expect(cleanup instanceof Error ? cleanup.message : '').not.toBe('work and cleanup failed');

      const failure = new Error('work failed');
      const both = await pilot.runBackground(task('bg3', 'cleanup-fail'), () => {
        throw failure;
      }).then(
        () => undefined,
        (error: unknown) => error,
      );
      if (!(both instanceof AggregateError)) throw new Error('expected an AggregateError');
      expect(both.message).toBe('work and cleanup failed');
      expect(both.cause).toBe(failure);
      expect(both.errors[0]).toBe(failure);

      const plain = await pilot.runBackground(task('bg4', 'ok'), () => {
        throw failure;
      }).then(
        () => undefined,
        (error: unknown) => error,
      );
      expect(plain).toBe(failure);
      expect(entry.hasScenario(task('bg4', 'a,ok'), 'ok')).toBe(true);
    });
  });

  it('T12-P6 a disconnect during initialize, on a request already read to its end, aborts through the close of the response', async () => {
    await withPilot({}, async ({ pilot, seen }) => {
      const { probe } = pilot.ports;
      const destroyed = probe.waitFor('destroy:end:gone1');
      // The body is read by the pilot before the scope exists: `request.aborted` can no longer fire, only the response can tell.
      const call = open(pilot.port, { method: 'POST', body: 'hello', headers: requestHeaders('gone1', 'acme', 'hold-honour,read-body') });
      await blockedOn(pilot, 'init:gone1', call);
      await probe.waitFor('request-ended:gone1');
      const closed = probe.waitFor('response-closed:gone1');
      call.abort();
      // The adapter listens to the close of the response before the pilot does: the abort is noted by now, or it will never be.
      await closed;
      expect(probe.events).not.toContain('request-aborted:gone1');
      expect(probe.events).toContain('abort-reason:gone1:HTTP request aborted');
      await destroyed;
      await seen.reported(1);
      const signal = probe.signalOf('gone1');
      expect(signal?.aborted).toBe(true);
      expect(signal?.reason instanceof Error ? signal.reason.message : '').toBe('HTTP request aborted');
      expect(seen.errors[0]).toBe(signal?.reason);
      expect(count(probe.events, 'destroy:start:gone1')).toBe(1);
      expect(probe.get('txBuilt')).toBe(0);
      expect(await call.done).toBeInstanceOf(Error);
    });
  });

  it('T12-P7 a resource that arrives after the abort is destroyed before the scope close completes', async () => {
    await withPilot({}, async ({ pilot, seen }) => {
      const { probe, holds } = pilot.ports;
      const aborted = probe.waitFor('aborted:late1');
      const destroyed = probe.waitFor('destroy:end:late1');
      const call = open(pilot.port, { headers: requestHeaders('late1', 'acme', 'late-resource') });
      await blockedOn(pilot, 'init:late1', call);
      call.abort();
      await aborted;
      // The factory ignores the signal: the scope is closing and waits for it.
      expect(probe.get('txBuilt')).toBe(0);
      holds.release('init:late1');
      await destroyed;
      await seen.reported(1);
      const order = ['tx-built-late:late1', 'tx-dispose:late1', 'destroy:end:late1'].map((event) => probe.events.indexOf(event));
      expect(order.every((index) => index >= 0)).toBe(true);
      expect(order).toEqual([...order].sort((a, b) => a - b));
      expect(probe.get('txLate')).toBe(1);
      expect(probe.get('txDisposed')).toBe(1);
      expect(seen.errors[0] instanceof Error ? seen.errors[0].message : '').toBe('HTTP request aborted');
    });
  });

  it('T12-P8 a streaming response keeps the scope until its pipeline has finished', async () => {
    await withPilot({}, async ({ pilot, seen }) => {
      const { probe } = pilot.ports;
      const reply = await send(pilot.port, { headers: requestHeaders('s1', 'acme', 'stream') });
      expect(reply.status).toBe(200);
      expect(reply.body).toBe('chunk-0\nchunk-1\nchunk-2\n');
      await pilot.idle();
      const at = (event: string): number => probe.events.indexOf(event);
      expect(at('stream-last:s1:alive=true')).toBeGreaterThanOrEqual(0);
      expect(at('stream-last:s1:alive=true')).toBeLessThan(at('stream-finished:s1'));
      expect(at('stream-finished:s1')).toBeLessThan(at('destroy:start:s1'));
      expect(at('destroy:start:s1')).toBeLessThan(at('tx-dispose:s1'));
      expect(seen.errors).toEqual([]);
    });
  });

  it('T12-P9 a disconnect during streaming, on a request read to its end, aborts the signal the handler holds, then tears the pipeline down', async () => {
    await withPilot({}, async ({ pilot, seen }) => {
      const { probe } = pilot.ports;
      // Read to its end: `request.aborted` cannot fire, so only the close of the response, after the headers went out, can abort.
      const call = open(pilot.port, { method: 'POST', body: 'hello', headers: requestHeaders('s2', 'acme', 'stream-pause,read-body') });
      expect(await Promise.race([call.firstChunk, call.done.then(() => 'no first chunk')])).toBe('chunk-0\n');
      await blockedOn(pilot, 'stream:s2', call);
      await probe.waitFor('request-ended:s2');
      const closed = probe.waitFor('response-closed:s2');
      call.abort();
      await closed;
      const at = (event: string): number => probe.events.indexOf(event);
      expect(probe.events).not.toContain('request-aborted:s2');
      // The signal fired while the pipeline was held on its second chunk: the handler saw it before its teardown ran.
      expect(at('stream-aborted:s2:HTTP request aborted')).toBeGreaterThanOrEqual(0);
      expect(at('abort-reason:s2:HTTP request aborted')).toBeGreaterThanOrEqual(0);
      await probe.waitFor('stream-teardown:s2');
      await seen.reported(1);
      expect(at('stream-aborted:s2:HTTP request aborted')).toBeLessThan(at('stream-teardown:s2'));
      expect(probe.signalOf('s2')?.aborted).toBe(true);
      expect(count(probe.events, 'destroy:start:s2')).toBe(1);
      expect(count(probe.events, 'destroy:end:s2')).toBe(1);
      expect(count(probe.events, 'tx-dispose:s2')).toBe(1);
      expect(seen.errors).toHaveLength(1);
    });
  });

  it('T12-P10 a request whose body has finished is not cancelled, even after more async work', async () => {
    await withPilot({}, async ({ pilot, seen }) => {
      const { probe, holds } = pilot.ports;
      const call = open(pilot.port, { method: 'POST', body: 'hello', headers: requestHeaders('p1', 'acme', 'post') });
      await blockedOn(pilot, 'post:p1', call);
      // The body is read and the request is over; the handler is still working. Another request goes through meanwhile.
      expect((await send(pilot.port, { headers: requestHeaders('p2', 'acme') })).status).toBe(200);
      expect(probe.signalOf('p1')?.aborted).toBe(false);
      holds.release('post:p1');
      const reply = await call.done;
      if (reply instanceof Error) throw reply;
      expect(reply.status).toBe(200);
      expect(json(reply).bodyBytes).toBe(5);
      expect(json(reply).aborted).toBe(false);
      expect(seen.errors).toEqual([]);
    });
  });

  it('T12-P11 no listener of the handler stays on a request or a response, whatever way the request ends', async () => {
    await withPilot({}, async ({ pilot, seen }) => {
      const { probe } = pilot.ports;
      for (const [id, scenario] of [['l1', 'ok'], ['l2', 'business-error'], ['l3', 'init-fail'], ['l4', 'stream']] as const) {
        const reply = await send(pilot.port, { headers: requestHeaders(id, 'acme', scenario) });
        expect(reply.status).toBe(id === 'l1' || id === 'l4' ? 200 : 500);
      }
      const gone = open(pilot.port, { headers: requestHeaders('l5', 'acme', 'hold-honour') });
      await blockedOn(pilot, 'init:l5', gone);
      gone.abort();
      await seen.reported(3);
      await probe.waitFor('destroy:end:l5');
      const result = await pilot.drain({ deadline: noDeadline() });
      expect(result).toEqual({ completed: true, pending: 0 });
      expect(pilot.listeners()).toBe(0);
      expect(pilot.inFlight()).toBe(0);
    });
  });

  it('T12-P12 a report that throws, or that rejects, changes neither the answer nor the error the application had', async () => {
    for (const style of ['throws', 'rejects'] as const) {
      const applicationErrors: unknown[] = [];
      const rejections: unknown[] = [];
      const onRejection = (reason: unknown): void => {
        rejections.push(reason);
      };
      process.on('unhandledRejection', onRejection);
      try {
        await withPilot({
          report: (error) => {
            applicationErrors.push(error);
            if (style === 'throws') throw new Error('logger down');
            return Promise.reject(new Error('logger down'));
          },
        }, async ({ entry, pilot }) => {
          const reply = await send(pilot.port, { headers: requestHeaders(`log-${style}`, 'acme', 'business-error') });
          expect(reply.status).toBe(500);
          expect(reply.body).toBe('Internal Server Error');
          expect(applicationErrors).toHaveLength(1);
          expect(applicationErrors[0]).toBeInstanceOf(entry.BusinessError);
          expect((await send(pilot.port, { headers: requestHeaders(`after-${style}`, 'acme') })).status).toBe(200);
          await pilot.drain({ deadline: noDeadline() });
        });
      } finally {
        process.off('unhandledRejection', onRejection);
      }
      expect(rejections).toEqual([]);
    }
  });

  it('T12-P13 drain stops accepting, waits for the handlers, and gives up at the deadline with the count still running', async () => {
    const watch = recorder();
    await withPilot({ observation: true, channel: watch.channel }, async ({ pilot }) => {
      const { probe, holds } = pilot.ports;
      const held = open(pilot.port, { headers: requestHeaders('d1', 'acme', 'hold-honour') });
      await blockedOn(pilot, 'init:d1', held);
      expect(pilot.inFlight()).toBe(1);
      expect(pilot.activeScopes()).toBe(1);

      let drained = false;
      const draining = pilot.drain({ deadline: noDeadline() }).then((result) => {
        drained = true;
        return result;
      });
      const refused = await open(pilot.port, { headers: requestHeaders('d2', 'acme') }).done;
      expect(errorCode(refused)).toBe('ECONNREFUSED');
      expect(drained).toBe(false);
      expect(pilot.inFlight()).toBe(1);

      holds.release('init:d1');
      expect(await draining).toEqual({ completed: true, pending: 0 });
      const reply = await held.done;
      if (reply instanceof Error) throw reply;
      expect(reply.status).toBe(200);
      expect(pilot.inFlight()).toBe(0);
      expect(pilot.activeScopes()).toBe(0);
      expect(probe.get('txDisposed')).toBe(1);
    });

    await withPilot({}, async ({ pilot }) => {
      const { probe, holds } = pilot.ports;
      const deadline = new AbortController();
      const destroyed = probe.waitFor('destroy:end:d3');
      const stuck = open(pilot.port, { headers: requestHeaders('d3', 'acme', 'late-resource') });
      await blockedOn(pilot, 'init:d3', stuck);
      const draining = pilot.drain({ deadline: deadline.signal });
      const closedByServer = probe.waitFor('aborted:d3');
      deadline.abort();
      // Giving up closes the connection of the stuck request: the handler sees its response close and aborts its signal.
      // The bound only ends the wait of a world where the server never closed it, so the failure is the assertion.
      await Promise.race([closedByServer, turns()]);
      expect(probe.events).toContain('aborted:d3');
      expect(await draining).toEqual({ completed: false, pending: 1 });
      expect(await stuck.done).toBeInstanceOf(Error);
      // The handler cannot finish before its resource arrives; once it does, the scope closes.
      holds.release('init:d3');
      await destroyed;
      await pilot.idle();
      expect(pilot.inFlight()).toBe(0);
      expect(probe.get('txDisposed')).toBe(1);
    });
  });

  it('T12-P21 a keep-alive client that has a request queued when the drain starts is told to close and is refused, never reset', async () => {
    await withPilot({}, async ({ pilot }) => {
      const { holds } = pilot.ports;
      const agent = new Agent({ keepAlive: true, maxSockets: 1 });
      try {
        // The pool holds one warm connection: the next two requests go through it, one after the other.
        expect((await send(pilot.port, { agent, headers: requestHeaders('w1', 'acme') })).status).toBe(200);
        const held = open(pilot.port, { agent, headers: requestHeaders('k1', 'acme', 'hold-honour') });
        await blockedOn(pilot, 'init:k1', held);
        const queued = open(pilot.port, { agent, headers: requestHeaders('k2', 'acme') });
        const draining = pilot.drain({ deadline: noDeadline() });
        holds.release('init:k1');
        const first = await held.done;
        if (first instanceof Error) throw first;
        expect(first.status).toBe(200);
        // The answer of a handler that started before the drain says the connection will not be reused.
        expect(first.headers.connection).toBe('close');
        const second = await queued.done;
        expect(['ECONNREFUSED', 503]).toContain(second instanceof Error ? errorCode(second) : second.status);
        expect(await draining).toEqual({ completed: true, pending: 0 });
      } finally {
        agent.destroy();
      }
    });
  });

  it('T12-P22 shutdown waits for a background task: its scope closes before the containers are destroyed', async () => {
    await withPilot({}, async ({ pilot }) => {
      const { probe, holds } = pilot.ports;
      const request = { id: 'bg-held', tenant: 'acme', scenario: 'ok' };
      const task = pilot.runBackground(request, async (services) => {
        await holds.wait('bg:bg-held');
        return (await services.orders.summary(request)).orders.length;
      });
      await holds.whenWaiting('bg:bg-held');
      let stopped = false;
      const stopping = pilot.shutdown({ deadline: noDeadline() }).then((result) => {
        stopped = true;
        return result;
      });
      // The application container goes last: the pool is closed with it. The bound ends the wait of a world that destroys it
      // while the task still runs; the assertion is what fails there.
      await Promise.race([probe.waitFor('pool-dispose'), turns()]);
      expect(probe.events).not.toContain('pool-dispose');
      expect(stopped).toBe(false);
      holds.release('bg:bg-held');
      expect(await task).toBe(2);
      expect(await stopping).toEqual({ completed: true, pending: 0 });
      const at = (event: string): number => probe.events.indexOf(event);
      expect(count(probe.events, 'destroy:end:bg-held')).toBe(1);
      expect(count(probe.events, 'tx-dispose:bg-held')).toBe(1);
      expect(at('tx-dispose:bg-held')).toBeGreaterThanOrEqual(0);
      expect(at('destroy:end:bg-held')).toBeLessThan(at('pool-dispose'));
      expect(at('tx-dispose:bg-held')).toBeLessThan(at('pool-dispose'));
    });
  });

  it('T12-P23 a handler that fails after its headers went out gets its response destroyed: a cut reply, never a second answer', async () => {
    await withPilot({}, async ({ pilot, seen }) => {
      const { probe } = pilot.ports;
      const call = open(pilot.port, { headers: requestHeaders('f1', 'acme', 'fail-after-headers') });
      const outcome = await call.done;
      // No client left: the server cut the reply, so the client sees an error. A complete 200 that ends with `Internal Server Error` is the failure.
      expect(outcome).toBeInstanceOf(Error);
      await pilot.idle();
      expect(seen.errors).toHaveLength(1);
      expect(seen.errors[0] instanceof Error ? seen.errors[0].message : '').toBe('failed after the headers');
      expect(count(probe.events, 'destroy:end:f1')).toBe(1);
      expect(count(probe.events, 'tx-dispose:f1')).toBe(1);
      // The server still serves.
      expect((await send(pilot.port, { headers: requestHeaders('f2', 'acme') })).status).toBe(200);
    });
  });

  it('T12-P24 a scope still open when the deadline has passed is not destroyed by the shutdown: it answers NEO_SCOPE_PARENT_DESTROYED and its own close still disposes what it owns', async () => {
    await withPilot({}, async ({ pilot }) => {
      const { probe, holds } = pilot.ports;
      const handle = pilot.bind({ id: 'late-scope', tenant: 'acme', scenario: 'ok' });
      await handle.initialize();
      const background = { id: 'bg-late', tenant: 'acme', scenario: 'ok' };
      const task = pilot.runBackground(background, async (services) => {
        await holds.wait('bg:bg-late');
        return (await services.orders.summary(background)).orders.length;
      });
      await holds.whenWaiting('bg:bg-late');
      const expired = new AbortController();
      expired.abort();
      const stopping = pilot.shutdown({ deadline: expired.signal });
      // The deadline has passed: the shutdown gives up on the task. The bound ends the wait of a world that waits for it anyway.
      const outcome = await Promise.race([stopping.then(() => 'returned' as const), turns()]);
      expect(outcome).toBe('returned');
      expect(errorCode((() => { try { handle.services(); } catch (error) { return error; } return undefined; })())).toBe('NEO_SCOPE_PARENT_DESTROYED');
      expect(count(probe.events, 'tx-dispose:late-scope')).toBe(0);
      await handle.destroy();
      expect(count(probe.events, 'tx-dispose:late-scope')).toBe(1);
      holds.release('bg:bg-late');
      expect(await task).toBe(2);
      expect(count(probe.events, 'tx-dispose:bg-late')).toBe(1);
    });
  });

  it('T12-P25 a request already closed when the adapter starts is cancelled before any scope is made', async () => {
    await withPilot({}, async ({ entry, pilot, seen }) => {
      const gate = deferred();
      const received = deferred();
      const gone = deferred();
      let created = 0;
      const adapter = entry.scopedHttp(
        () => {
          created += 1;
          return pilot.bind({ id: 'pre1', tenant: 'acme', scenario: 'ok' });
        },
        async () => {},
        seen.report,
      );
      const server = await entry.listen(async (request, response) => {
        response.once('close', gone.open);
        received.open();
        await gate.promise;
        await adapter(request, response);
      });
      try {
        const call = open(server.port, { headers: requestHeaders('pre1', 'acme') });
        await received.promise;
        call.abort();
        await gone.promise;
        gate.open();
        await server.idle();
        expect(created).toBe(0);
        expect(seen.errors).toHaveLength(1);
        expect(seen.errors[0] instanceof Error ? seen.errors[0].message : '').toBe('HTTP request aborted');
      } finally {
        gate.open();
        const expired = new AbortController();
        expired.abort();
        await server.drain({ deadline: expired.signal });
      }
    });
  });

  it('T12-P26 a connection that is neither idle nor a handler when the handlers are done is closed at the deadline', async () => {
    await withPilot({}, async ({ pilot }) => {
      // The head of a request that never ends: no handler starts, and the server does not call the connection idle.
      const socket = connect({ host: '127.0.0.1', port: pilot.port });
      const clientClosed = new Promise<'closed'>((resolve) => {
        socket.once('close', () => resolve('closed'));
        socket.once('error', () => {});
      });
      try {
        socket.write('GET / HTTP/1.1\r\nhost: pilot\r\nx-request-id: partial\r\n');
        // A whole request on another connection: the partial one was accepted before it.
        expect((await send(pilot.port, { headers: requestHeaders('e1', 'acme') })).status).toBe(200);
        const deadline = new AbortController();
        let returned = false;
        const draining = pilot.drain({ deadline: deadline.signal }).then((result) => {
          returned = true;
          return result;
        });
        expect(await Promise.race([draining.then(() => 'returned' as const), turns(50)])).toBe('turns');
        expect(returned).toBe(false);
        deadline.abort();
        expect(await draining).toEqual({ completed: true, pending: 0 });
        expect(await Promise.race([clientClosed, turns()])).toBe('closed');
      } finally {
        socket.destroy();
      }
    });
  });

  it('T12-P14 a service the application owns is not rewired by a request dependency', async () => {
    await withPilot({}, async ({ entry, pilot }) => {
      const first = pilot.bind({ id: 'o1', tenant: 'acme', scenario: 'ok' });
      const second = pilot.bind({ id: 'o2', tenant: 'globex', scenario: 'ok' });
      try {
        await first.initialize();
        await second.initialize();
        const fromApp = pilot.app.resolve(entry.AppAuditor);
        expect(first.services().auditor).toBe(fromApp);
        expect(second.services().auditor).toBe(fromApp);
        expect(fromApp.loggerScope).toBe('app');
        expect(first.services().orders).not.toBe(second.services().orders);
        const reply = await send(pilot.port, { headers: requestHeaders('o3', 'acme') });
        expect(json(reply).auditorScope).toBe('app');
        expect(json(reply).loggerScope).toBe('request:acme/o3');
        fromApp.note('audited');
        const lines = pilot.ports.probe.events.filter((event) => event.startsWith('log:app:'));
        expect(lines.filter((line) => line.includes('acme') || line.includes('globex'))).toEqual([]);
      } finally {
        await first.destroy();
        await second.destroy();
      }
    });
  });

  it('T12-P15 a scope is bound to the values it is given: a missing one is refused, a given one is borrowed', async () => {
    await withPilot({}, async ({ pilot }) => {
      const createScope: unknown = Reflect.get(pilot.requests, 'createScope');
      if (typeof createScope !== 'function') throw new Error('the request model has no createScope');
      let refusal: unknown;
      try {
        Reflect.apply(createScope, pilot.requests, [{ values: [] }]);
      } catch (error) {
        refusal = error;
      }
      expect(errorCode(refusal)).toBe('NEO_SCOPE_INPUT_MISSING');

      let disposed = 0;
      const given = { id: 'b1', tenant: 'acme', scenario: 'ok', dispose: (): void => { disposed += 1; } };
      const other = { id: 'b2', tenant: 'globex', scenario: 'ok', dispose: (): void => { disposed += 1; } };
      const first = pilot.bind(given);
      const second = pilot.bind(other);
      try {
        await first.initialize();
        await second.initialize();
        expect(first.services().requestService.request).toBe(given);
        expect(second.services().requestService.request).toBe(other);
        expect(first.services().requestService.request).not.toBe(second.services().requestService.request);
      } finally {
        await first.destroy();
        await second.destroy();
      }
      expect(disposed).toBe(0);
    });
  });
});

describe('T12 production-http: the observation adapter', () => {
  it('T12-P16 with observation on, the scope count and the events come from the container; a failing sink changes no answer', async () => {
    const watch = recorder();
    await withPilot({ observation: true, channel: watch.channel }, async ({ pilot }) => {
      expect(pilot.activeScopes()).toBe(0);
      const side = pilot.bind({ id: 'x1', tenant: 'acme', scenario: 'ok' });
      // A scope the handlers did not make: only the container knows it is open.
      expect(pilot.activeScopes()).toBe(1);
      await side.destroy();
      expect(pilot.activeScopes()).toBe(0);
      expect((await send(pilot.port, { headers: requestHeaders('x2', 'acme') })).status).toBe(200);
      const published = watch.events.filter((event): event is { phase: string; kind: string; scopeId: string } => (
        typeof event === 'object' && event !== null && 'phase' in event && 'kind' in event && 'scopeId' in event
      ));
      expect(published.length).toBeGreaterThan(0);
      expect(published.some((event) => event.phase === 'construct' && event.kind === 'end')).toBe(true);
      expect(published.some((event) => event.phase === 'dispose' && event.kind === 'end')).toBe(true);
      await pilot.drain({ deadline: noDeadline() });
      expect(pilot.activeScopes()).toBe(0);
    });

    let attempts = 0;
    const failing = { publish: (): void => { attempts += 1; throw new Error('sink down'); } };
    await withPilot({ observation: true, channel: failing }, async ({ pilot, seen }) => {
      const reply = await send(pilot.port, { headers: requestHeaders('x3', 'acme') });
      expect(reply.status).toBe(200);
      expect(json(reply).tenant).toBe('acme');
      expect(attempts).toBeGreaterThan(0);
      expect(seen.errors).toEqual([]);
    });
  });

  it('T12-P16b with observation on, a failing initialize is attributed to its phase and its registration, and carries the NEO code of the error and no other', async () => {
    interface Step {
      readonly phase: string;
      readonly kind: string;
      readonly outcome?: string;
      readonly registrationId: string;
      readonly errorCode?: string;
    }
    const steps = (events: readonly unknown[]): Step[] => events.filter((event): event is Step => (
      typeof event === 'object' && event !== null
      && 'phase' in event && typeof event.phase === 'string'
      && 'kind' in event && typeof event.kind === 'string'
      && 'registrationId' in event && typeof event.registrationId === 'string'
    ));
    const watch = recorder();
    await withPilot({ observation: true, channel: watch.channel }, async ({ pilot }) => {
      // A request that succeeds names the registration the pilot opens with its pool: the id the failure must carry.
      expect((await send(pilot.port, { headers: requestHeaders('g1', 'acme') })).status).toBe(200);
      await pilot.idle();
      const transaction = steps(watch.events).filter((step) => step.phase === 'initialize' && step.kind === 'end' && /^Transaction_[0-9a-f]+$/.test(step.registrationId));
      expect(transaction).toHaveLength(1);
      const registrationId = transaction[0]?.registrationId;

      // One failing request, and the steps it published.
      const fail = async (id: string, scenario: string | undefined): Promise<Step[]> => {
        const before = watch.events.length;
        const reply = await send(pilot.port, { headers: requestHeaders(id, 'acme', scenario) });
        expect(reply.status).toBe(500);
        await pilot.idle();
        return steps(watch.events.slice(before));
      };
      const ended = (failed: readonly Step[]): Step[] => failed.filter((step) => step.kind === 'end' && step.outcome === 'error');

      const failed = await fail('f1', 'init-fail');
      // The end of the initialize step says which phase failed and which registration it was.
      const ends = ended(failed);
      const initializeEnd = ends.filter((step) => step.phase === 'initialize');
      expect(initializeEnd).toHaveLength(1);
      expect(initializeEnd[0]?.registrationId).toBe(registrationId);
      // Nothing else ended in error: no other registration is blamed.
      expect(new Set(ends.map((step) => step.registrationId))).toEqual(new Set([registrationId]));
      // The pilot throws a plain Error, which has no NEO code: the end carries none (and not its message as a code).
      expect(ends.filter((step) => 'errorCode' in step)).toEqual([]);
      // The event holds scalars only: not the value, not the message, not the stack.
      for (const step of failed) {
        expect(Object.keys(step).filter((key) => ['value', 'message', 'stack', 'error', 'cause'].includes(key))).toEqual([]);
      }
      expect(JSON.stringify(failed)).not.toContain('initialize failed');

      // The same failure with an error that carries a NEO code: both ends of that registration (its construct, nested in its initialize) carry the code, no other step does.
      pilot.ports.latency = () => Promise.reject(Object.assign(new Error('pool refused'), { code: 'NEO_CONTAINER_BUSY' }));
      const coded = await fail('f2', undefined);
      expect(ended(coded).map((step) => ({ phase: step.phase, registrationId: step.registrationId, errorCode: step.errorCode })).sort((left, right) => left.phase.localeCompare(right.phase))).toEqual([
        { phase: 'construct', registrationId, errorCode: 'NEO_CONTAINER_BUSY' },
        { phase: 'initialize', registrationId, errorCode: 'NEO_CONTAINER_BUSY' },
      ]);
      expect(coded.filter((step) => !(step.kind === 'end' && step.outcome === 'error')).filter((step) => 'errorCode' in step)).toEqual([]);

      // A code that is not a NEO code is not forwarded: it can be a message or a payload of the mock I/O.
      pilot.ports.latency = () => Promise.reject(Object.assign(new Error('pool down'), { code: 'ECONNREFUSED' }));
      const foreign = await fail('f3', undefined);
      expect(ended(foreign).filter((step) => 'errorCode' in step)).toEqual([]);
      expect(JSON.stringify(foreign)).not.toContain('ECONNREFUSED');
    });
  });

  it('T12-P16 an adapter hands back the unsubscribe of the target and counts what the snapshot says', async () => {
    const entry = await loadPilot({ observation: false });
    let subscribed = 0;
    let unsubscribed = 0;
    const target = {
      observe(): () => void {
        subscribed += 1;
        return () => {
          unsubscribed += 1;
        };
      },
      stateSnapshot: () => ({
        state: 'ready' as const,
        constructs: 0,
        initializes: 0,
        disposes: 0,
        failures: 0,
        cancellations: 0,
        inFlight: { construct: 0, initialize: 0, dispose: 0 },
        activeScopes: 4,
      }),
    };
    const stop = entry.attachObservation(target, { publish: () => {} });
    expect(subscribed).toBe(1);
    expect(unsubscribed).toBe(0);
    stop();
    expect(unsubscribed).toBe(1);
    expect(entry.activeScopes(target)).toBe(4);
    expect(entry.activeScopes(target, 1)).toBe(3);
    // No observation in the build: nothing is subscribed, nothing is counted, and stopping is harmless.
    expect(entry.activeScopes({})).toBeUndefined();
    expect(() => entry.attachObservation({}, { publish: () => {} })()).not.toThrow();
  });

  it('T12-P16 with observation off the pilot serves, publishes nothing and has no scope count', async () => {
    const watch = recorder();
    await withPilot({ observation: false, channel: watch.channel }, async ({ pilot, seen }) => {
      const reply = await send(pilot.port, { headers: requestHeaders('y1', 'acme') });
      expect(reply.status).toBe(200);
      expect(json(reply).tenant).toBe('acme');
      expect(watch.events).toEqual([]);
      expect(pilot.activeScopes()).toBeUndefined();
      expect(seen.errors).toEqual([]);
    });
    await withPilot({ observation: true }, async ({ pilot }) => {
      // Built with observation but started without a channel: nothing subscribed, no count asked for.
      expect((await send(pilot.port, { headers: requestHeaders('y2', 'acme') })).status).toBe(200);
      expect(pilot.activeScopes()).toBeUndefined();
    });
  });
});

describe('T12 production-http: the built bundle', () => {
  const expectedFile = path.join(repoRoot, 'tests/e2e/fixtures/production-http.expected.json');

  it('T12-P19 the scripted run of the container and of the hand assembly equals the pinned report', async () => {
    const bundle = await buildPilot({ observation: false });
    expect(bundle.warnings).toEqual([]);
    const entry = await loadPilot({ observation: false });
    const report = await entry.run();
    const expected: unknown = JSON.parse(readFileSync(expectedFile, 'utf8'));
    expect(report).toEqual(expected);
    expect(report).toMatchObject({ same: true });
  });

  it('T12-P20b the bundle of the pilot requires node:http and node:stream and nothing else from Node', async () => {
    const { code } = await buildPilot({ observation: true });
    const required = new Set([...code.matchAll(/require\("(node:[^"]+)"\)/g)].map((match) => match[1]));
    expect(required).toEqual(new Set(['node:http', 'node:stream', 'node:stream/promises']));
    expect(code).not.toContain('async_hooks');
  });
});

// #107: the guide gives the commands that build and start the example. They run here on a copy of the folder, with the
// workspace packages in its node_modules (the published versions lack the main-only APIs the pilot uses).
describe('T12 production-http: the run commands of the guide', () => {
  let copy = '';
  let build: { status: number | null; output: string } = { status: null, output: 'not built' };

  interface Served {
    readonly status: number | Error;
    readonly code: number | null;
    readonly signal: NodeJS.Signals | null;
    readonly stdout: string;
  }

  function exited(child: ChildProcess): Promise<{ code: number | null; signal: NodeJS.Signals | null }> {
    if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve({ code: child.exitCode, signal: child.signalCode });
    return new Promise((resolve) => child.once('exit', (code, signal) => resolve({ code, signal })));
  }

  /** Starts `node serve.mjs` on a free port, sends one request, sends SIGTERM and waits for the process to end. */
  async function serveOnce(): Promise<Served> {
    const child = spawn(process.execPath, ['serve.mjs'], { cwd: copy, env: { ...process.env, PORT: '0' }, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    try {
      const port = await new Promise<number | Error>((resolve) => {
        child.stdout?.on('data', (chunk: Buffer) => {
          stdout += chunk.toString('utf8');
          const found = /listening (\d+)/.exec(stdout);
          if (found) resolve(Number(found[1]));
        });
        child.once('exit', () => resolve(new Error(`serve.mjs ended before it listened: ${stdout}${stderr}`)));
      });
      const status = port instanceof Error ? port : (await send(port, { headers: requestHeaders('r1', 'acme') })).status;
      const end = exited(child);
      child.kill('SIGTERM');
      const { code, signal } = await end;
      return { status, code, signal, stdout };
    } finally {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    }
  }

  beforeAll(() => {
    copy = mkdtempSync(path.join(tmpdir(), 't12-guide-run-'));
    cpSync(path.join(repoRoot, 'examples/production-http'), copy, {
      recursive: true,
      filter: (source) => !/[\\/](node_modules|dist)$/.test(source),
    });
    const modules = path.join(copy, 'node_modules');
    mkdirSync(path.join(modules, '@djodjonx'), { recursive: true });
    symlinkSync(path.join(repoRoot, 'packages/neosyringe'), path.join(modules, '@djodjonx/neosyringe'), 'junction');
    symlinkSync(path.join(repoRoot, 'packages/unplugin'), path.join(modules, '@djodjonx/neosyringe-plugin'), 'junction');
    symlinkSync(realpathSync(path.join(repoRoot, 'packages/unplugin/node_modules/esbuild')), path.join(modules, 'esbuild'), 'junction');
    const run = spawnSync(process.execPath, ['build.mjs'], { cwd: copy, encoding: 'utf8' });
    build = { status: run.status, output: `${run.stdout}\n${run.stderr}` };
  }, 60000);

  afterAll(() => {
    if (copy !== '') rmSync(copy, { recursive: true, force: true });
  });

  it('#107 the guide\'s build and serve scripts answer 200 and stop on SIGTERM', async () => {
    const guide = readFileSync(path.join(repoRoot, 'docs/guide/production-http.md'), 'utf8');

    expect(guide).toMatch(/npm install -D [^\n]*esbuild[^\n]*@djodjonx\/neosyringe-plugin/);
    expect(guide).toContain('node build.mjs');
    expect(guide).toContain('node serve.mjs');
    expect(build.status, build.output).toBe(0);
    const served = await serveOnce();
    expect(served.status).toBe(200);
    expect(served.code !== null || served.signal !== null).toBe(true);
  }, 60000);

  // On Windows, kill('SIGTERM') ends the process without running its handler: the drain is checked elsewhere.
  it.runIf(process.platform !== 'win32')('#107 serve.mjs drains on SIGTERM and prints the result of the drain', async () => {
    expect(build.status, build.output).toBe(0);
    const served = await serveOnce();
    expect(served.stdout).toContain(JSON.stringify({ completed: true, pending: 0 }));
    expect(served.code).toBe(0);
  }, 60000);
});
