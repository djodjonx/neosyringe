// #region user-service
// services/user.service.ts
import type { ILogger } from './logger.ts';

export class UserService {
  private logger: ILogger;

  constructor(logger: ILogger) {
    this.logger = logger;
  }

  createUser(name: string) {
    this.logger.log(`Creating user: ${name}`);
    return { id: crypto.randomUUID(), name };
  }
}
// #endregion user-service
