import { useInterface } from '@djodjonx/neosyringe';

export interface Logger {
  log(message: string): void;
}

export const LoggerToken = useInterface<Logger>();

export class ConsoleLogger implements Logger {
  log(message: string): void {
    console.log(`[LOG] ${message}`);
  }
}
