import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';

// #region services
interface Logger {
  log(message: string): string;
}

class ConsoleLogger implements Logger {
  log(message: string): string {
    return `console: ${message}`;
  }
}

class SilentLogger implements Logger {
  log(): string {
    return 'silent';
  }
}

const logger = useInterface<Logger>();

export const container = defineBuilderConfig({
  name: 'AliasOverrideApp',
  injections: [{ token: ConsoleLogger }, { token: logger, useExisting: ConsoleLogger }],
});
// #endregion services

export async function run() {
  // #region alias
  // Override the target: the alias, and every service that reads it, see the mock.
  await container.override(ConsoleLogger, () => new SilentLogger());
  const viaAlias = container.resolve(logger).log('hi');
  const viaTarget = container.resolve(ConsoleLogger).log('hi');

  // Override the alias itself: refused, nothing changes. The message names the target.
  const refused = await container.override(logger, () => new SilentLogger()).then(
    () => 'accepted',
    (error: unknown) => (error instanceof Error && 'code' in error ? String(error.code) : 'no code'),
  );
  await container.clearOverrides();
  // #endregion alias
  const restored = container.resolve(logger).log('hi').split(':')[0];
  await container.destroy();
  return { viaAlias, viaTarget, refused, restored };
}
