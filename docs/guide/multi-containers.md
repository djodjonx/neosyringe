# Several containers per file

A file may hold several `defineBuilderConfig` calls. Each container is validated on its own.

<<< @/../examples/new-api/multi-containers.ts#containers

## Class names and the `name` field

Every call gets its own generated class, with a hash of its file and position in the class name. Two containers never collide, with a `name` or without one.

`name` is not part of the class identity. It is the label that error messages carry:

```text
[UserModule] Service not found or token not registered: SomeToken
```

Nothing checks the name. Two containers may share one, in one file or across files, and both are generated correctly. The only cost is an ambiguous message: `[MyContainer] Service not found` does not say which `MyContainer` threw. Give each container a distinct, descriptive name, such as `UserModule` or `AuthModule`, and not `Container1`.

## Independent validation

A missing dependency in one container does not touch another. The build reports an error on the container whose registration is wrong, and the message names it.

## When to use several containers

- **One container per module.** The user module and the product module each have their own registrations.
- **A test container next to the real one.** Share the registrations with [partials](./partials.md).
- **A shared kernel.** One container provides the shared services, and the others read it with `useContainer`. See [Parent containers](./parent-container.md).

Group related containers in one file, such as `di/auth.containers.ts`. Past about five containers in a file, split by module.

## When a call is not read

A call the build cannot transform, such as a bare `return defineBuilderConfig({...})`, is reported with `NEO_CONFIG_UNSUPPORTED`. Assign it to a `const` first. See [Unsupported container shape](/api/errors#unsupported-container-shape).

## See also

- [Registering services](./registering.md): every injection shape.
- [Splitting the config](./partials.md): `extends` and `definePartialConfig`.
- [Multi registration](./multi.md): several providers for one token.
