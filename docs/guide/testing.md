# Testing

Replace a service with a mock, await the call, then resolve. Start with this Vitest config, `vitest.config.ts`:

<<< @/../examples/setup/vitest/vitest.config.ts

`testOverrides: true` turns the test API on. Without it, the calls reject with `NEO_TEST_API_DISABLED`. For a separate tsconfig, set the `project` option beside it: `project: 'tsconfig.test.json'`. Jest is not supported: use Vitest. Its `fsModuleCache` works: each run builds the containers again.

Install the packages:

```bash
npm install @djodjonx/neosyringe
npm install -D @djodjonx/neosyringe-plugin typescript@~6.0.3 vitest
```

Beside the config, `tsconfig.json`:

<<< @/../examples/setup/vitest/tsconfig.json

The container, `container.ts`:

<<< @/../examples/setup/vitest/container.ts

Its test, `service.test.ts`:

<<< @/../examples/setup/vitest/service.test.ts

Run it:

```bash
npx vitest run
```

`override` rebuilds the caches of the container, so `Welcome` is built again around the mock. `clearOverrides()` puts the real mailer back.

## Build with `testOverrides: true`

The [plugin option](/api/plugin-options) is off by default, and a production build refuses it.

The test API belongs to the full profile. A `minimal` container has no `override` and no `on`: see [Profiles](./profiles.md).

An override replaces a singleton. Each override resets all caches of the container, so drop what you resolved before. The mock is borrowed: the container never disposes it. `override` of a `multi` token rejects with `NEO_OVERRIDE_MULTI_UNSUPPORTED`. The details are in [Types](/api/container#the-test-api).

## Several mocks, then a reset

The next block has its own `container`, where `mailer` and `sms` are two interface tokens.

`overrideMany` installs a batch in one step. The whole batch is checked first: a token twice is `NEO_OVERRIDE_DUPLICATE`, and a `multi` token or a factory that is not a function refuses it too. A refused batch invokes, disposes and changes nothing. `clearOverrides` removes every mock. Await each call before the next `resolve`: while one runs, another call rejects with `NEO_CONTAINER_BUSY`.

<<< @/../examples/new-api/testing.ts#setup

<<< @/../examples/new-api/testing.ts#reset

## A scoped mock through a child container

`scoped: true` replaces a token for the services this container builds. It does not rewire a service the parent already owns. Test the consumer, not only the token:

<<< @/../examples/new-api/mock.ts#containers

- `child.resolve(Service).logger.name()` is `'fake'`. `Service` is registered in the child with `scoped: true`, so it is built there around the child's `FakeLogger`.
- `parent.resolve(Service).logger.name()` is `'real'`. This `Service` is parent-owned: replacing `Logger` in the child does not change it. A test that registers only the mock `Logger` and resolves `Service` through the parent sees the real logger.
- With `await app.override(...)`, the consumer is rebuilt around the mock, and again around the real logger after `await app.clearOverrides()`.

## Mock a parent service

`override` on a parent reaches its children, and `clearOverrides` too.

<<< @/../examples/new-api/parent-mock.ts#containers

<<< @/../examples/new-api/parent-mock.ts#mock

## Override an alias

Override the target, not the alias. Every alias of the target sees the mock. Overriding the alias itself rejects with `NEO_OVERRIDE_ALIAS_UNSUPPORTED`, and `overrideMany` refuses the whole batch. See [Aliases](./aliases.md).

<<< @/../examples/new-api/alias-override.ts#services

<<< @/../examples/new-api/alias-override.ts#alias

## Test a disposable

`destroy()` is final. Afterwards `resolve()` and `initialize()` throw `NEO_CONTAINER_DESTROYED`, and a second `destroy()` does nothing. Give each test its own scope, destroy the scope, and leave the shared parent open.

<<< @/../examples/new-api/testing.ts#disposable

## Test an async service

A mock for an async token is a synchronous factory, and the container does not close its result. After a reconfiguration of an async container, call `await container.initialize()` again before you resolve.

<<< @/../examples/new-api/testing.ts#async

## When the option is off

Without `testOverrides: true`, every call of the test API rejects with `NEO_TEST_API_DISABLED`.
