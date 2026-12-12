---
layout: home

hero:
  name: NeoSyringe
  text: Compile-Time DI
  tagline: Dependency injection resolved at build time. No reflection, no decorators, just pure TypeScript.
  image:
    src: /logo.png
    alt: NeoSyringe
  actions:
    - theme: brand
      text: Get started
      link: /guide/quick-start
    - theme: alt
      text: View on GitHub
      link: https://github.com/djodjonx/neosyringe

features:
  - title: Interface as Tokens
    details: Native support for useInterface<ILogger>() without manual Symbols. TypeScript interfaces work seamlessly.
  - title: Generated Containers
    details: No reflection, no reflect-metadata. The container is generated at build time, in a full or a minimal profile.
  - title: Compile-Time Safety
    details: Detect circular dependencies, missing bindings, and type mismatches in your IDE with the same analysis as the build.
---

## Why Choose NeoSyringe?

When a DI container resolves bindings at runtime, a missing or wrong binding shows up when `resolve()` runs. How other libraries behave is on the [alternatives page](/guide/comparison), from their own documentation and with the access date.

NeoSyringe works as a **compiler plugin**:

- Generate optimized factories at build time
- Errors detected in your IDE
- Automatic interface IDs
- Pure TypeScript, no decorators

## Quick Example

Pure TypeScript classes, no decorators.

::: code-group

```typescript [services/logger.ts]
// services/logger.ts
export interface ILogger {
  log(msg: string): void;
}

export class ConsoleLogger implements ILogger {
  log(msg: string) {
    console.log(`[LOG] ${msg}`);
  }
}
```

```typescript [services/user.service.ts]
// services/user.service.ts
import type { ILogger } from './logger';

export class UserService {
  private logger: ILogger;

  constructor(logger: ILogger) {
    this.logger = logger;
  }

  createUser(name: string) {
    this.logger.log(`Creating user: ${name}`);
    return { id: crypto.randomUUID(), name };
  }
}
```

```typescript [container.ts]
// container.ts
import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
import { type ILogger, ConsoleLogger } from './services/logger';
import { UserService } from './services/user.service';

export const container = defineBuilderConfig({
  name: 'AppContainer',
  injections: [
    // Bind interface to implementation
    { token: useInterface<ILogger>(), provider: ConsoleLogger },

    // Autowire class (dependencies resolved automatically)
    { token: UserService }
  ]
});
```

```typescript [main.ts]
// main.ts
import { container } from './container';
import { UserService } from './services/user.service';

// Resolve with full type safety - no type assertions!
const userService = container.resolve(UserService);
// Type: UserService ✅ (automatically inferred)

const user = userService.createUser('John Doe');
// Full auto-completion available!

console.log(user); // { id: 'xxx-xxx', name: 'John Doe' }
```

:::

The build plugin replaces your `defineBuilderConfig(...)` with a generated container class. No reflection, no decorators. Sizes are measured, never promised: see [Profiles](/guide/profiles).
