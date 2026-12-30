import { useInterface } from '@djodjonx/neosyringe';

export interface Logger {
  log(message: string): void;
}

export interface Mailer {
  send(message: string): void;
}

export const LoggerToken = useInterface<Logger>();
export const MailerToken = useInterface<Mailer>();

export class ConsoleLogger implements Logger {
  log(message: string): void {
    console.log(`[LOG] ${message}`);
  }
}

export class LogMailer implements Mailer {
  constructor(private readonly logger: Logger) {}

  send(message: string): void {
    this.logger.log(message);
  }
}
