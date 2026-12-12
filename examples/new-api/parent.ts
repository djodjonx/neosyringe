import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';

interface Logger {
  log(message: string): string;
}

class ConsoleLogger implements Logger {
  log(message: string): string {
    return `console: ${message}`;
  }
}

class FileLogger implements Logger {
  log(message: string): string {
    return `file: ${message}`;
  }
}

class UserService {
  constructor(readonly logger: Logger) {}
}

class OrderService {
  constructor(readonly logger: Logger) {}
}

// #region container
const logger = useInterface<Logger>();

// The parent owns the logger. Both modules ask it, so both get the same instance.
export const sharedKernel = defineBuilderConfig({
  name: 'SharedKernel',
  injections: [{ token: logger, provider: ConsoleLogger }],
});

export const userModule = defineBuilderConfig({
  name: 'UserModule',
  useContainer: sharedKernel,
  injections: [{ token: UserService }],
});

export const orderModule = defineBuilderConfig({
  name: 'OrderModule',
  useContainer: sharedKernel,
  injections: [{ token: OrderService }],
});
// #endregion container

// #region hierarchy
// Containers chain: the last one resolves its own services, then Domain's, then Infrastructure's.
export const infrastructure = defineBuilderConfig({
  name: 'Infrastructure',
  injections: [{ token: logger, provider: ConsoleLogger }],
});

export const domain = defineBuilderConfig({
  name: 'Domain',
  useContainer: infrastructure,
  injections: [{ token: UserService }],
});

export const application = defineBuilderConfig({
  name: 'Application',
  useContainer: domain,
  injections: [{ token: OrderService }],
});
// #endregion hierarchy

// #region lifecycle
// `scoped: true` replaces the token for this container only, and may change its lifecycle.
export const fileModule = defineBuilderConfig({
  name: 'FileModule',
  useContainer: sharedKernel,
  injections: [{ token: logger, provider: FileLogger, lifecycle: 'transient', scoped: true }],
});
// #endregion lifecycle

export async function run() {
  const shared = userModule.resolve(UserService).logger === orderModule.resolve(OrderService).logger;
  const chained = application.resolve(UserService).logger.log('from the chain');
  const kernelLogger = sharedKernel.resolve(logger) === sharedKernel.resolve(logger);
  const transient = fileModule.resolve(logger) !== fileModule.resolve(logger);
  const local = fileModule.resolve(logger).log('local');
  const result = { shared, chained, kernelLogger, transient, local };
  await fileModule.destroy();
  await orderModule.destroy();
  await userModule.destroy();
  await application.destroy();
  await domain.destroy();
  await infrastructure.destroy();
  await sharedKernel.destroy();
  return result;
}
