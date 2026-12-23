import { expect, test } from 'bun:test';
import { container } from '../src/container';
import { UserService } from '../src/services/user.service';

test('creates a user', () => {
  const user = container.resolve(UserService).createUser('John Doe');

  expect(user.name).toBe('John Doe');
});
