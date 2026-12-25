import { defineBuilderConfig, observationChannel } from '@djodjonx/neosyringe';

// #region container
class Mailer {
  send(): string {
    return 'sent';
  }
}

export const container = defineBuilderConfig({
  name: 'ObservedApp',
  injections: [{ token: Mailer }],
});
// #endregion container

export async function run() {
  // #region subscribe
  // Both members exist only in a build with the option `observation`: write `observe?.` and `stateSnapshot?.`.
  const stop = container.observe?.((event) => {
    if (event.kind === 'end' && event.outcome === 'error') console.warn(event.phase, event.registrationId, event.errorCode ?? 'no NEO code');
  });
  const snapshot = container.stateSnapshot?.();
  // #endregion subscribe

  // #region trace
  // The adapter forwards each event, as it is, to anything with `publish(message)`.
  const channel = { messages: [] as unknown[], publish(message: unknown): void { this.messages.push(message); } };
  const stopTrace = container.observe?.(observationChannel(channel));
  // #endregion trace

  container.resolve(Mailer).send();
  stop?.();
  stopTrace?.();
  const result = { observe: typeof container.observe, stateSnapshot: typeof container.stateSnapshot };
  void snapshot;
  await container.destroy();
  return result;
}
