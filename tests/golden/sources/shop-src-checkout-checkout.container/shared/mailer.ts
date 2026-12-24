import type { Config } from './config';
import type { Logger } from './logger';

export class Mailer {
  constructor(private readonly config: Config, private readonly logger: Logger) {}

  send(to: string, subject: string): void {
    this.logger.info(`mail to ${to}: ${subject} (${this.config.shopName})`);
  }
}
