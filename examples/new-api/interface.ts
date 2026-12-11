import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';

// #region interface
interface ILogger {
  log(message: string): string;
}

class ConsoleLogger implements ILogger {
  log(message: string): string {
    return `console: ${message}`;
  }
}

export const container = defineBuilderConfig({
  name: 'InterfaceApp',
  injections: [{ token: useInterface<ILogger>(), provider: ConsoleLogger }],
});
// #endregion interface

export function run(): string {
  // #region resolve
  const logger = container.resolve(useInterface<ILogger>());
  const line: string = logger.log('hello');
  // #endregion resolve
  return line;
}
