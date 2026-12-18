import { defineBuilderConfig } from '@djodjonx/neosyringe';

// #region class
class UserRepository {
  findAll(): string[] {
    return ['ana', 'bob'];
  }
}

class UserService {
  constructor(private readonly repo: UserRepository) {}

  names(): string {
    return this.repo.findAll().join(', ');
  }
}

export const container = defineBuilderConfig({
  name: 'ClassApp',
  injections: [{ token: UserRepository }, { token: UserService }],
});
// #endregion class

// #region optional
class Greeter {
  constructor(private readonly telemetry?: { track(event: string): void }) {}

  greet(): string {
    this.telemetry?.track('greet');
    return this.telemetry === undefined ? 'no telemetry' : 'telemetry';
  }
}

export const optional = defineBuilderConfig({
  name: 'OptionalApp',
  injections: [{ token: Greeter }],
});
// #endregion optional

export function run(): string {
  // #region resolve
  const service = container.resolve(UserService);
  const names: string = service.names();
  // #endregion resolve
  return `${names}; ${optional.resolve(Greeter).greet()}`;
}
