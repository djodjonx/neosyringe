import { defineBuilderConfig, useInterface, type AbortSignalLike } from '@djodjonx/neosyringe';

interface Database {
  name: string;
}

interface Cache {
  name: string;
}

class Client {
  constructor(readonly config: unknown) {}
}

const databaseToken = useInterface<Database>();
const cacheToken = useInterface<Cache>();
const clientToken = useInterface<Client>();

async function openDatabase(): Promise<Database> {
  return { name: 'database' };
}

async function openCache(): Promise<Cache> {
  return { name: 'cache' };
}

// #region concurrency
export const container = defineBuilderConfig({
  name: 'App',
  initialization: { concurrency: 4 },
  injections: [
    { token: databaseToken, useFactory: true, dependencies: [], provider: async () => openDatabase() },
    { token: cacheToken, useFactory: true, dependencies: [], provider: async () => openCache() },
  ],
});
// #endregion concurrency

// Resolves when the work is done, rejects with `signal.reason` when the signal aborts.
declare function work(signal: AbortSignalLike): Promise<unknown>;

// #region signal
// Pass the signal to whatever the factory waits on: it aborts when the initialization is cancelled.
export const withSignal = defineBuilderConfig({
  name: 'WithSignal',
  injections: [
    {
      token: clientToken,
      useFactory: true,
      dependencies: [],
      provider: async (ctx) => {
        const config = await work(ctx.signal);
        return new Client(config);
      },
    },
  ],
});
// #endregion signal

export async function run() {
  await container.initialize();
  const names = [container.resolve(databaseToken).name, container.resolve(cacheToken).name];
  await container.destroy();
  await withSignal.destroy();
  return names;
}
