// #region container
// container.ts
import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
import { type ILogger, ConsoleLogger } from './services/logger';
import { UserService } from './services/user.service';

export const container = defineBuilderConfig({
  name: 'AppContainer',
  injections: [
    // Bind interface to implementation
    // oxlint-disable-next-line react-hooks/rules-of-hooks -- useInterface is a NeoSyringe token, not a React hook
    { token: useInterface<ILogger>(), provider: ConsoleLogger },

    // Autowire class (dependencies resolved automatically)
    { token: UserService }
  ]
});
// #endregion container
