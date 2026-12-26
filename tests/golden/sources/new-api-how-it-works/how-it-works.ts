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

class ApiService {
  constructor(private readonly logger: Logger) {}

  call(): string {
    return `api via ${this.logger.log('call').split(':')[0]}`;
  }
}

const logger = useInterface<Logger>();
// #endregion services

// #region container
// You write this. The build plugin replaces the call with a generated container class.
export const container = defineBuilderConfig({
  name: 'AppContainer',
  injections: [
    { token: logger, provider: ConsoleLogger },
    { token: ApiService },
  ],
});
// #endregion container

// #region use
export async function run() {
  const answer = container.resolve(ApiService).call();
  await container.destroy();
  return answer;
}
// #endregion use
