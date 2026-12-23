// #region container
// container.ts
import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
import { type ILogger, ConsoleLogger } from './services/logger.ts';
import { UserService } from './services/user.service.ts';

export const container = defineBuilderConfig({
  name: 'AppContainer',
  injections: [
    // Bind interface to implementation
    { token: useInterface<ILogger>(), provider: ConsoleLogger },

    // Autowire class (dependencies resolved automatically)
    { token: UserService }
  ]
});
// #endregion container
