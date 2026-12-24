import type { Logger } from '../shared/logger';

export class BackofficeLogger implements Logger {
  info(message: string): void {
    console.log(`[back office] ${message}`);
  }
}
