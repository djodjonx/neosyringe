# Scopes

`createScope()` returns a new container built from the same recipes. It copies no instance and does not call `initialize()`.

<<< @/../examples/new-api/scopes.ts#container

<<< @/../examples/new-api/scopes.ts#use

- Two scopes of a root container have their own singletons. Two scopes of a child container share the parent's services and own their local ones.
- Closing a scope closes neither the container it came from nor the parent.
- A `useValue` expression is evaluated once, so every scope gets the same value by reference. Put a value that must differ per scope in a factory.
- Overrides and `on` listeners are not copied to a scope.
- `createScope()` on a destroyed container throws `NEO_CONTAINER_DESTROYED`.
- A scope of a graph with async factories must be initialized: call `await scope.initialize()` before its first `resolve`, or `resolve` throws `NEO_NOT_INITIALIZED`.
- There is no request context. A scope per request is something you create and close yourself.

`scope.resolve(Repo)` is checked like a resolve on the container the scope came from. A receiver the build cannot decide, such as `get().createScope()`, stays `NEO_UNKNOWN_CONTAINER`. `validation: 'compatible'` turns only that undecidable case into a warning in the usage check. It does not make legacy factories legal: see the [Upgrading guide](./upgrading.md).

## Scope inputs <Badge type="tip" text="main only" />

A scope often needs data that belongs to one request, one tenant or one transaction. A builder that declares `scopeInputs` receives it in `createScope({ values })`, and the services of that scope read it like any other dependency. A scope never copies the values of the scope it comes from.

<<< @/../examples/new-api/scope-inputs.ts#container

<<< @/../examples/new-api/scope-inputs.ts#scopes

- **The builder is a model.** It has `createScope` and `destroy` only (`ContainerTemplate`, see [types](/api/container#containertemplate-and-boundcontainer)). Its `resolve` throws `NEO_SCOPE_INPUTS_UNBOUND` when called from untyped code.
- **Everything is checked first.** Each input is required, once, in any order. An unknown, repeated or missing input, and options of the wrong shape, are refused before any value is stored or any factory runs: see [errors](/api/errors#thrown-at-run-time-by-the-generated-container).
- **A value is present when you give it.** `{ token, useValue: undefined }` is the value `undefined`. An entry you leave out is missing.
- **Values are borrowed.** `scope.destroy()` disposes the singletons the scope built, never a value you gave, even a disposable one.
- **Each scope has its own state.** Its values, its singletons and its destruction. Destroying one changes neither the model, nor its parents, nor a sibling.
- **A destroyed parent is refused.** `createScope({ values })` throws `NEO_SCOPE_PARENT_DESTROYED` when a parent was destroyed.
- **An input is an interface or a property token**, never a class and never `multi`. A partial cannot declare `scopeInputs`: declare them on the builder.
