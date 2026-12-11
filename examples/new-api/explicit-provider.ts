import { defineBuilderConfig } from '@djodjonx/neosyringe';

// #region explicit-provider
class UserService {
  validate(): string {
    return 'checked';
  }
}

class TestUserService extends UserService {
  override validate(): string {
    return 'skipped';
  }
}

export const container = defineBuilderConfig({
  name: 'ExplicitProviderApp',
  injections: [{ token: UserService, provider: TestUserService }],
});
// #endregion explicit-provider

export function run(): string {
  return container.resolve(UserService).validate();
}
