import { RenamedRepo as AliasedRepo, Service } from './reexport';
import DefaultService, { type ILogger } from './lib';
import * as lib from './lib';

export abstract class Base {
  abstract run(): void;
}

export class Derived extends Base implements ILogger {
  run(): void {}

  log(message: string): void {
    void message;
  }
}

const extra = { extra: true };

export default async function main(flag: boolean, ...rest: string[]): Promise<void> {
  const settings = { name: 'syntax', count: 1, flag, ...extra };
  const { name } = settings;
  const logger: ILogger = { log: (message) => void message };
  logger.log(`${name} ${rest.length}`);
  const made = new AliasedRepo<string>('x', logger);
  made.item = lib.answer > 1 ? 'a' : 'b';
  void [Service, DefaultService, -1, !flag];
}

export { settingsOf };
const settingsOf = (value: number) => ({ value });

function tag(_target: unknown, _context: unknown): void {}

export class Tagged {
  static count = 0;
  static {
    Tagged.count = 1;
  }

  @tag
  label = 'tagged';
}
