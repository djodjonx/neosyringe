# Registering services

Each entry of `injections` pairs a token with a provider. One section per form.

## Class

Register the class. NeoSyringe fills the constructor from the other registrations.

<<< @/../examples/new-api/class.ts#class

`resolve(UserService)` builds the repository first, then the service. `names()` returns `ana, bob`.

A constructor parameter marked `?`, or typed `T | undefined`, is optional. If nothing registers it, it is `undefined` and the build does not fail. A parameter that is required still fails the build.

<<< @/../examples/new-api/class.ts#optional

Resolving `Greeter` gives a greeter that returns `no telemetry`.

A class with type parameters is registered the same way. The token stands for the class written with no type argument: `{ token: Box }` of `class Box<T = number>` fills a parameter typed `Box` or `Box<number>`. A parameter typed `Repo<User>` asks for a token of its own: `{ token: useInterface<Repo<User>>(), provider: Repo }`. Register it one way: both registrations are `NEO_DUPLICATE_PROVIDER`. `resolve`, factory `dependencies` and the factory context take `Box` and `useInterface<Box>()`. The class written over a `useInterface<Box>()` registration is refused when no `provider`, `dependencies` or parent of the container reads it, or when the container cannot name it (not exported by another file, `declare class`, type-only export).

## Interface

An interface has no runtime value, so `useInterface<T>()` makes its token. At build time it becomes a unique id.

<<< @/../examples/new-api/interface.ts#interface

`logger.log('hello')` returns `console: hello`. The id comes from where the interface is declared, so any file that names the same interface gets the same token.

## Token object

Tokens can live in one object. Write it `as const` (or `satisfies`) so each member keeps its own `useInterface<T>()` call.

Write `export const TOKENS = { Logger: useInterface<ILogger>(), Repo: useInterface<IRepo>() } as const;` once, and read `TOKENS.Logger` or `TOKENS.Repo` where a token is wanted.
`TOKENS.Logger` and `TOKENS.Repo` are two tokens with two ids. The build follows the object from another file, a namespace import (`T.Logger`), a default import, a nested object (`TOKENS.a.Logger`), `TOKENS['Logger']` and a const that copies a member.

The build refuses a read it cannot follow to its `useInterface<T>()` call: a destructured member (`const { Logger } = TOKENS`), a static class member, or a member a later spread (`...OTHER`) may overwrite. A cast over a token object (`(TOKENS as any).Logger`) is followed: the cast changes the type, not the value. It fails with [`NEO_TOKEN_UNSUPPORTED`](/api/errors#neo-token-unsupported) and the reason `interface-token-unfollowed`, at the token. Read the member from the object (`TOKENS.Logger`) instead.

## Explicit provider

Give a class token a different class as its provider.

<<< @/../examples/new-api/explicit-provider.ts#explicit-provider

`resolve(UserService)` returns a `TestUserService`, so `validate()` returns `skipped`. Use it to swap an implementation in a test.

## Abstract class

An abstract class can be a token. Give it a concrete class as its provider.

<<< @/../examples/new-api/abstract-token.ts#abstract

`resolve(Mailer)` is typed `Mailer` and returns an `SmtpMailer`, so `send('ana')` returns `smtp: ana`.

An abstract class is not a provider, and it cannot be registered alone. Give it a concrete class or a [factory](./factories.md).

## Value

Register an object you already have. The container uses it as it is.

<<< @/../examples/new-api/value.ts#value

A value is always a singleton. `first` and `second` are the same object, and `first.apiUrl` is `http://localhost`.

<<< @/../examples/new-api/value.ts#resolve

`useValue` takes an interface token or a [property token](#property-token). Give a string, a number or a boolean to a property token. It does not take a class token. For an instance you built yourself, use a [factory](./factories.md). The [error reference](/api/errors#usevalue-with-a-class-token) shows the message.

## Property token

A property token injects a string, a number or a boolean into a constructor parameter. The class stays free of any container code.

<<< @/../examples/new-api/property-token.ts#property-token

`useProperty(ApiService, 'apiUrl')` belongs to that parameter of that class. `useProperty(OtherService, 'apiUrl')` is another token. `useValue` or a [factory](./factories.md) gives each token its value. The service receives both values.

<<< @/../examples/new-api/property-token.ts#resolve

`line` is `https://api.example.com 5000`.

## Next

Build a service with your own function: [Factories](./factories.md).
