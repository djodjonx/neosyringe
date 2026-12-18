import { type ILogger, answer, Repo } from './lib';
import { RenamedRepo, Service } from './reexport';

const first = Symbol('first');
const local = new RenamedRepo<ILogger>({ log: (message: string) => void message });

export class Used {
  constructor(
    readonly service: Service,
    readonly repo: Repo<string>,
  ) {}
}

export const registry = { first, local, answer };
