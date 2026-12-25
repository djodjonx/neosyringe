import { expect, it } from 'vitest';
import { container } from './container';
import { UserService } from './services/user.service';

it('resolves the user service from the container', () => {
  expect(container.resolve(UserService).createUser('Ada').name).toBe('Ada');
});
