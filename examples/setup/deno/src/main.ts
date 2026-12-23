// #region main
// main.ts
import { container } from './container.ts';
import { UserService } from './services/user.service.ts';

// Resolve with full type safety - no type assertions!
const userService = container.resolve(UserService);
// Type: UserService ✅ (automatically inferred)

const user = userService.createUser('John Doe');
// Full auto-completion available!

console.log(user); // { id: 'xxx-xxx', name: 'John Doe' }
// #endregion main
