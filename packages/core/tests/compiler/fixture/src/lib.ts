export interface ILogger {
  log(message: string): void;
}

export class Repo<T> {
  constructor(
    public item: T,
    public logger?: ILogger,
  ) {}

  get(): T {
    return this.item;
  }
}

export type Id = string | number;

export const answer = 42;

export function makeRepo(): Repo<string> {
  return new Repo('made');
}

export default class DefaultService {
  constructor(readonly repo: Repo<string>) {}
}
