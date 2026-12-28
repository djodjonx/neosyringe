import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
import { ConsoleLogger, LoggerToken, type Logger } from '@acme/tokens';

export const container = defineBuilderConfig({
  injections: [{ token: useInterface<Logger>(), provider: ConsoleLogger }]
});

container.resolve(LoggerToken).log('shared token');
