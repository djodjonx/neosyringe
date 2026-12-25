/// <reference lib="esnext.disposable" />
import { defineBuilderConfig } from '@djodjonx/neosyringe';

// #region services
const closed: string[] = [];

class Connection {
  readonly name = 'connection';

  dispose(): void {
    closed.push(this.name);
  }
}

class Repo {
  readonly name = 'repo';

  constructor(readonly connection: Connection) {}

  async dispose(): Promise<void> {
    closed.push(this.name);
  }
}
// #endregion services

// #region container
// The container owns what it builds. `destroy()` calls `dispose()` once per instance, in the reverse order of construction.
export const container = defineBuilderConfig({
  name: 'DisposalApp',
  injections: [{ token: Connection }, { token: Repo }],
});
// #endregion container

// #region using
async function handle(): Promise<void> {
  await using scope = container.createScope();
  scope.resolve(Repo);
} // `scope.destroy()` ran here: the repo closed, then the connection
// #endregion using

export async function run() {
  await handle();
  const afterUsing = [...closed];
  closed.length = 0;

  // #region destroy
  const scope = container.createScope();
  scope.resolve(Repo);
  await scope.destroy();
  const afterFirstDestroy = [...closed];
  await scope.destroy();
  // #endregion destroy

  await container.destroy();
  return { afterUsing, afterFirstDestroy, afterSecondDestroy: [...closed] };
}
