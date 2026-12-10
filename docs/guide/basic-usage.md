# Basic Usage

Learn the fundamental concepts and injection patterns in NeoSyringe.

## Container Configuration

All configuration is done through `defineBuilderConfig`:

```typescript
import { defineBuilderConfig } from '@djodjonx/neosyringe';

export const container = defineBuilderConfig({
  name: 'MyContainer',      // Optional: container name for debugging
  injections: [             // Required: list of injections
    // ... your injections
  ],
  extends: [],              // Optional: inherit from partials
  useContainer: undefined   // Optional: parent container
});
```

## Injection Types

### Class Token (Autowire)

The simplest form - register a class and let NeoSyringe resolve its dependencies:

```typescript
class UserRepository {
  findAll() { return []; }
}

class UserService {
  constructor(private repo: UserRepository) {}
}

export const container = defineBuilderConfig({
  injections: [
    { token: UserRepository },
    { token: UserService }  // Dependencies auto-resolved
  ]
});
```

### Interface Token

Use `useInterface<T>()` to bind interfaces to implementations:

```typescript
import { useInterface } from '@djodjonx/neosyringe';

interface ILogger {
  log(msg: string): void;
}

class ConsoleLogger implements ILogger {
  log(msg: string) { console.log(msg); }
}

class FileLogger implements ILogger {
  log(msg: string) { /* write to file */ }
}

export const container = defineBuilderConfig({
  injections: [
    { token: useInterface<ILogger>(), provider: ConsoleLogger }
  ]
});

// Resolve by interface
const logger = container.resolve(useInterface<ILogger>());
```

::: tip Automatic ID Generation
`useInterface<ILogger>()` generates a unique string ID at compile-time. You don't need to manage Symbols manually!
:::

### Explicit Provider

Override the default implementation:

```typescript
class UserService {
  // ...
}

class MockUserService extends UserService {
  // Test implementation
}

export const container = defineBuilderConfig({
  injections: [
    { token: UserService, provider: MockUserService }
  ]
});
```

### Factory Provider

Use factory functions for dynamic instantiation. A factory declares `dependencies`, even when the list is empty. Each block below is a region of `examples/new-api/factories.ts`, typechecked and run by `tests/e2e/t20-docs-examples.test.ts`.

<<< @/../examples/new-api/factories.ts#arrow

A factory with dependencies receives a `FactoryContext`:

<<< @/../examples/new-api/factories.ts#with-dependencies

A named function works the same way. `FactoryContext` is imported from `@djodjonx/neosyringe`:

<<< @/../examples/new-api/factories.ts#imports

<<< @/../examples/new-api/factories.ts#named-function

### Value Provider

Register a pre-built object directly — no class, no factory function:

```typescript
import { useInterface } from '@djodjonx/neosyringe';

interface AppConfig {
  apiUrl: string;
  debug: boolean;
}

export const container = defineBuilderConfig({
  injections: [
    {
      token: useInterface<AppConfig>(),
      useValue: {
        apiUrl: process.env.API_URL ?? 'http://localhost',
        debug: process.env.NODE_ENV === 'development'
      }
    }
  ]
});
```

::: tip
Use `useValue` for config objects and pre-created instances. For primitive values (string, number, boolean), use `useProperty` instead.
:::

### Property Token

Inject primitive values (string, number, boolean) while keeping classes pure:

<<< @/../examples/new-api/factories.ts#properties

::: info Type Safety
`useProperty(ApiService, 'apiUrl')` creates a unique token scoped to that specific class parameter. This means `useProperty(ServiceA, 'url')` ≠ `useProperty(ServiceB, 'url')`.
:::

## Resolving Services

The `container.resolve()` method provides **full type safety** without any type assertions:

```typescript
import { container } from './container';
import { UserService } from './services/user.service';
import { useInterface } from '@djodjonx/neosyringe';
import type { ILogger } from './services/logger';

// ✅ Resolve by class - Type: UserService
const userService = container.resolve(UserService);
userService.createUser('John'); // Full auto-completion!

// ✅ Resolve by interface - Type: ILogger  
const logger = container.resolve(useInterface<ILogger>());
logger.log('Hello'); // ILogger methods available

// ✅ Resolve by property - Type: string
const apiUrl = container.resolve(useProperty<string>(ApiService, 'apiUrl'));
apiUrl.toUpperCase(); // String methods work
```

### Type Inference

TypeScript automatically infers the return type from the token:

```typescript
// No type assertion needed!
const service = container.resolve(UserService);
// Type: UserService ✅

// Compare with other DI libraries:
// ❌ const service = container.get('UserService') as UserService;
```

::: tip IDE Support
Your IDE will provide full auto-completion for resolved services. No more guessing what methods are available!
:::

### Several Tokens at Once: `resolveMany` <Badge type="tip" text="main only" />

`resolveMany([a, b, c])` resolves several tokens in one call and returns a tuple typed position by position. The list must be a literal: the build reads it. A scope has the same method.

<<< @/../examples/new-api/resolve-many.ts#container

<<< @/../examples/new-api/resolve-many.ts#resolve-many

`tests/e2e/g07-docs-examples.test.ts` compiles this file and runs it with the built plugin in strict mode.

## Where the build checks `resolve` <Badge type="tip" text="main only" />

The build checks every `resolve`, `resolveAll` and `resolveMany` call against the container it is called on. It has to know which container that is without running your code.

It follows:

- the const assigned from `defineBuilderConfig`, also through an import or a property that holds it;
- the result of `createScope()` on such a container;
- a parameter, a property, a class field or a variable annotated `typeof` that const (`box: typeof app`), or `typeof` the scope, also through an import or a namespace (`typeof ns.app`).

The build trusts the annotation. It does not check what the caller passes: a caller can pass another container, and the build then checks the call against the wrong one. The run time still throws for a token the container passed does not have.

```typescript
import { defineBuilderConfig } from '@djodjonx/neosyringe';

class Repo {}
export const app = defineBuilderConfig({ injections: [{ token: Repo }] });

// The annotation names the container: the build follows it and trusts it.
function load(box: typeof app) {
  return box.resolve(Repo);
}
export const run = () => load(app);
```

Bind a scope to the data of the request, and resolve on the scope:

<<< @/../examples/production-http/src/container.ts#bind

It cannot follow a container that reaches the call through a parameter, a property or a field typed `Container`, or through a function that returns one. Each of these fails with `NEO_UNKNOWN_CONTAINER`:

```typescript
import { defineBuilderConfig, type Container } from '@djodjonx/neosyringe';

class Repo {}
export const app = defineBuilderConfig({ injections: [{ token: Repo }] });

// A parameter: the build does not know which container the caller passes.
export function load(box: Container) {
  return box.resolve(Repo);
}
```

```typescript
import { defineBuilderConfig, type Container } from '@djodjonx/neosyringe';

class Repo {}
export const app = defineBuilderConfig({ injections: [{ token: Repo }] });

// A property of an object typed `Container`.
export function load(holder: { box: Container }) {
  return holder.box.resolve(Repo);
}
```

```typescript
import { defineBuilderConfig, type Container } from '@djodjonx/neosyringe';

class Repo {}
export const app = defineBuilderConfig({ injections: [{ token: Repo }] });

// A field of a class.
export class Loader {
  constructor(private readonly box: Container) {}
  load() {
    return this.box.resolve(Repo);
  }
}
```

```typescript
import { defineBuilderConfig, type Container } from '@djodjonx/neosyringe';

class Repo {}
export const app = defineBuilderConfig({ injections: [{ token: Repo }] });

// A function that returns a container.
function pick(): Container {
  return app;
}
export const repo = pick().resolve(Repo);
```

Resolve on the const or on its `createScope()` result, and pass the resolved service to the code that needs it, not the container.

With `validation: 'compatible'` in the options of the plugin, the build keeps going and prints one warning for each receiver it cannot follow. The CLI and the editor stay strict.

```typescript
import { defineBuilderConfig, type Container } from '@djodjonx/neosyringe';

class Repo {}
export const app = defineBuilderConfig({ injections: [{ token: Repo }] });

// With validation: 'compatible': one NEO_UNKNOWN_CONTAINER warning, and the build goes on.
function load(box: Container) {
  return box.resolve(Repo);
}
export const run = () => load(app);
```

## Partials (Modular Configuration)

Split configuration into reusable modules:

```typescript
// logging.partial.ts
import { definePartialConfig, useInterface } from '@djodjonx/neosyringe';

export const loggingConfig = definePartialConfig({
  injections: [
    { token: useInterface<ILogger>(), provider: ConsoleLogger }
  ]
});

// database.partial.ts
export const databaseConfig = definePartialConfig({
  injections: [
    { token: useInterface<IDatabase>(), provider: PostgresDatabase }
  ]
});

// container.ts
export const container = defineBuilderConfig({
  extends: [loggingConfig, databaseConfig], // Inherit injections
  injections: [
    { token: UserService },
    { token: OrderService }
  ]
});
```

### Declaring external dependencies with `expects`

In feature-first architectures, a partial's services often depend on tokens registered in a shared kernel or parent container. Use `expects` to declare these peer dependencies:

```typescript
// shared/sharedKernel.ts
export const sharedKernel = defineBuilderConfig({
  injections: [
    { token: useInterface<ICacheClient>(), provider: RedisCacheClient },
    { token: useInterface<ITokenService>(), provider: JwtTokenService },
  ]
});

// user/config.ts
export const userPartial = definePartialConfig({
  // Declare tokens coming from the host — suppresses false-positive analyzer errors
  expects: [
    useInterface<ICacheClient>(),
    useInterface<ITokenService>(),
  ],
  injections: [
    { token: Login },    // Login depends on ICacheClient and ITokenService
    { token: Register },
  ]
});

// app/container.ts
export const appContainer = defineBuilderConfig({
  useContainer: sharedKernel,  // ← provides ICacheClient and ITokenService
  extends: [userPartial],
});
```

::: info Validation
- `userPartial` validates cleanly — `expects` tells the analyzer those tokens are external.
- `appContainer` is validated to actually provide every token declared in `expects`. Missing tokens produce an error on the builder.
:::

## Complete Example

```typescript
// interfaces.ts
export interface ILogger {
  log(msg: string): void;
}

export interface IUserRepository {
  findById(id: string): User | null;
}

// implementations.ts
export class ConsoleLogger implements ILogger {
  log(msg: string) { console.log(`[LOG] ${msg}`); }
}

export class InMemoryUserRepository implements IUserRepository {
  private users = new Map<string, User>();
  
  findById(id: string) {
    return this.users.get(id) ?? null;
  }
}

// services.ts
export class UserService {
  constructor(
    private logger: ILogger,
    private repo: IUserRepository
  ) {}

  getUser(id: string) {
    this.logger.log(`Fetching user ${id}`);
    return this.repo.findById(id);
  }
}

// container.ts
import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';

export const container = defineBuilderConfig({
  name: 'AppContainer',
  injections: [
    { token: useInterface<ILogger>(), provider: ConsoleLogger },
    { token: useInterface<IUserRepository>(), provider: InMemoryUserRepository },
    { token: UserService }
  ]
});

// main.ts
import { container } from './container';

const userService = container.resolve(UserService);
const user = userService.getUser('123');
```

