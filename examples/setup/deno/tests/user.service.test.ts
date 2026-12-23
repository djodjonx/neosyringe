import { container } from '../src/container.ts';
import { UserService } from '../src/services/user.service.ts';

Deno.test('creates a user', () => {
  const user = container.resolve(UserService).createUser('John Doe');

  if (user.name !== 'John Doe') throw new Error(`the user is named ${user.name}`);
});
