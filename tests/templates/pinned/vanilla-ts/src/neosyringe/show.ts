// The quick start, then a value resolved from the container, written in the page.
import './main';
import { container } from './container';
import { userSchema } from './schema';
import { UserService } from './services/user.service';

const user = userSchema.parse(container.resolve(UserService).createUser('John Doe'));
const output = document.createElement('p');
output.id = 'neosyringe';
output.textContent = `Resolved from the container: ${user.name}`;
document.body.prepend(output);
