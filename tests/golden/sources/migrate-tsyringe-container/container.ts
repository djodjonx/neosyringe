import 'reflect-metadata';
import { container as legacyContainer, injectable } from 'tsyringe';
import { declareContainerTokens, defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';

// #region legacy
// Your existing tsyringe setup stays as it is.
@injectable()
class AuthService {
  validateToken(token: string): boolean {
    return token === 'valid-token';
  }
}

@injectable()
class LegacyUserRepository {
  findById(id: string): { id: string; name: string } {
    return { id, name: 'John' };
  }
}

legacyContainer.registerSingleton(AuthService);
legacyContainer.registerSingleton(LegacyUserRepository);
// #endregion legacy

// #region declare
// Say which classes tsyringe provides. The build checks `resolve(AuthService)` against this list.
const legacy = declareContainerTokens<{
  AuthService: AuthService;
  LegacyUserRepository: LegacyUserRepository;
}>(legacyContainer);
// #endregion declare

// #region bridge
interface UserRepository {
  findById(id: string): { id: string; name: string };
}

interface Logger {
  log(message: string): string;
}

class ConsoleLogger implements Logger {
  log(message: string): string {
    return `console: ${message}`;
  }
}

class UserService {
  constructor(
    private repo: UserRepository, // an interface: the factory below reads it from tsyringe
    private logger: Logger,
    readonly auth: AuthService, // a declared class: the tsyringe instance itself
  ) {}

  greet(id: string): string {
    return this.logger.log(`hello ${this.repo.findById(id).name}`);
  }
}

export const appContainer = defineBuilderConfig({
  name: 'AppContainer',
  useContainer: legacy,
  injections: [
    {
      token: useInterface<UserRepository>(),
      useFactory: true,
      dependencies: [],
      provider: () => legacyContainer.resolve(LegacyUserRepository),
    },
    { token: useInterface<Logger>(), provider: ConsoleLogger },
    { token: UserService },
  ],
});
// #endregion bridge

// #region run
const auth = appContainer.resolve(AuthService); // the tsyringe instance
auth.validateToken('valid-token'); // true

const userService = appContainer.resolve(UserService);
userService.greet('1'); // 'console: hello John'
// #endregion run

export function run() {
  return {
    validToken: appContainer.resolve(AuthService).validateToken('valid-token'),
    wrongToken: appContainer.resolve(AuthService).validateToken('wrong-token'),
    sameInstance: appContainer.resolve(AuthService) === legacyContainer.resolve(AuthService),
    sameInService: appContainer.resolve(UserService).auth === legacyContainer.resolve(AuthService),
    greeting: appContainer.resolve(UserService).greet('1'),
  };
}
