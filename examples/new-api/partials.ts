import { defineBuilderConfig, definePartialConfig, useInterface } from '@djodjonx/neosyringe';

interface ILogger {
  log(message: string): string;
}

class ConsoleLogger implements ILogger {
  log(message: string): string {
    return `console: ${message}`;
  }
}

// #region extends
const loggingConfig = definePartialConfig({
  injections: [{ token: useInterface<ILogger>(), provider: ConsoleLogger }],
});

class OrderService {
  constructor(private readonly logger: ILogger) {}

  place(): string {
    return this.logger.log('order placed');
  }
}

export const container = defineBuilderConfig({
  name: 'PartialsApp',
  extends: [loggingConfig],
  injections: [{ token: OrderService }],
});
// #endregion extends

interface ICache {
  hit(): string;
}

class MemoryCache implements ICache {
  hit(): string {
    return 'cache hit';
  }
}

// #region expects
export const sharedKernel = defineBuilderConfig({
  name: 'SharedKernel',
  injections: [{ token: useInterface<ICache>(), provider: MemoryCache }],
});

class Login {
  constructor(private readonly cache: ICache) {}

  attempt(): string {
    return this.cache.hit();
  }
}

const userPartial = definePartialConfig({
  expects: [useInterface<ICache>()],
  injections: [{ token: Login }],
});

export const appContainer = defineBuilderConfig({
  name: 'AppContainer',
  useContainer: sharedKernel,
  extends: [userPartial],
});
// #endregion expects

export function run(): string {
  return `${container.resolve(OrderService).place()}; ${appContainer.resolve(Login).attempt()}`;
}
