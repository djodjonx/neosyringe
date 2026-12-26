/// <reference lib="esnext.disposable" />
import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';

// #region setup
interface Mailer {
  send(to: string): string;
}

interface Sms {
  send(to: string): string;
}

class SmtpMailer implements Mailer {
  send(to: string): string {
    return `smtp:${to}`;
  }
}

class TwilioSms implements Sms {
  send(to: string): string {
    return `sms:${to}`;
  }
}

class Welcome {
  constructor(readonly mailer: Mailer) {}

  run(to: string): string {
    return this.mailer.send(to);
  }
}

const mailer = useInterface<Mailer>();
const sms = useInterface<Sms>();

export const container = defineBuilderConfig({
  name: 'TestedApp',
  injections: [{ token: mailer, provider: SmtpMailer }, { token: sms, provider: TwilioSms }, { token: Welcome }],
});
// #endregion setup

// #region smallest
// Build with `testOverrides: true`. Await the override, then resolve: the consumer is rebuilt around the mock.
export async function smallest(): Promise<string> {
  await container.override(mailer, () => ({ send: (to: string) => `fake:${to}` }));
  const sent = container.resolve(Welcome).run('ana'); // 'fake:ana'
  await container.clearOverrides();
  return sent;
}
// #endregion smallest

// #region reset
export async function reset(): Promise<string[]> {
  await container.overrideMany([
    [mailer, () => ({ send: (to: string) => `a:${to}` })],
    [sms, () => ({ send: (to: string) => `b:${to}` })],
  ]);
  const mocked = [container.resolve(mailer).send('ana'), container.resolve(sms).send('ana')];
  await container.clearOverrides();
  return [...mocked, container.resolve(mailer).send('ana')]; // the real mailer is back
}
// #endregion reset

// #region disposable
class Connection {
  closed = false;

  dispose(): void {
    this.closed = true;
  }
}

export const disposables = defineBuilderConfig({
  name: 'Disposables',
  injections: [{ token: Connection }],
});

// A scope closes what it built. `await using` calls `scope.destroy()` when the block ends.
export async function disposable(): Promise<boolean> {
  let built: Connection;
  {
    await using scope = disposables.createScope();
    built = scope.resolve(Connection);
  }
  return built.closed; // true
}
// #endregion disposable

// #region async
interface Client {
  id: string;
}

const client = useInterface<Client>();

export const asyncApp = defineBuilderConfig({
  name: 'AsyncTested',
  injections: [{ token: client, useFactory: true, dependencies: [], provider: async (): Promise<Client> => ({ id: 'real' }) }],
});

// After a reconfiguration of an async container, initialize again before you resolve.
export async function asyncService() {
  await asyncApp.initialize();
  const real = asyncApp.resolve(client).id;
  await asyncApp.override(client, () => ({ id: 'fake' }));
  await asyncApp.initialize();
  const fake = asyncApp.resolve(client).id;
  await asyncApp.clearOverrides();
  await asyncApp.initialize();
  return { real, fake, restored: asyncApp.resolve(client).id };
}
// #endregion async

export async function run() {
  const first = await smallest();
  const many = await reset();
  const closed = await disposable();
  const service = await asyncService();
  await container.destroy();
  await disposables.destroy();
  await asyncApp.destroy();
  return { smallest: first, many, closed, service };
}
