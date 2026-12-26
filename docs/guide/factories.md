# Factories

A factory builds a service with your own function. Set `useFactory: true` and list its `dependencies`, even when the list is empty.

## Factory

<<< @/../examples/new-api/factories.ts#arrow

The provider returns the value. Use a factory for a configuration read at start-up, a resource you open, or an instance you built yourself.

### Factory with Dependencies

List the tokens the factory reads in `dependencies`. The provider receives a `FactoryContext`: `resolve`, `resolveAll` and `resolveMany` for those tokens only, and a `signal` that aborts when the initialization is cancelled. See [Async Factories](/api/container#what-a-factory-sees).

<<< @/../examples/new-api/factories.ts#services

<<< @/../examples/new-api/factories.ts#with-dependencies

### A named function

The provider can be a named function. `FactoryContext` is imported from `@djodjonx/neosyringe`.

<<< @/../examples/new-api/factories.ts#imports

<<< @/../examples/new-api/factories.ts#database

<<< @/../examples/new-api/factories.ts#named-function

### An instance you built

A class token cannot take `useValue`. Return the instance from a factory instead.

<<< @/../examples/new-api/factories.ts#existing-instance

### A missing `dependencies` list

The type lets you leave `dependencies` out. The strict build does not: it fails with `NEO_FACTORY_DEPENDENCIES_REQUIRED`.

<<< @/../examples/new-api/errors/factory-dependencies.ts

```text
NEO_FACTORY_DEPENDENCIES_REQUIRED: factory 'useInterface<IConfig>()' requires a dependencies list.
```

Add `dependencies: []` when the factory needs nothing. [The API reference](/api/types#what-the-build-checks-in-a-factory) says how the build reads the list.
