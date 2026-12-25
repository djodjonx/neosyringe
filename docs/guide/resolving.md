# Resolving

`container.resolve(token)` returns the service. Its type comes from the token, so no cast is needed. The first two samples read the containers of [Registering services](./registering.md#class).

<<< @/../examples/new-api/class.ts#resolve

## Resolve by token

A class token gives the class. An interface token gives the interface.

<<< @/../examples/new-api/interface.ts#resolve

A property token gives its primitive type. A token registered with `multi: true` is read with `resolveAll`, which returns every registration. Your editor lists the methods of the service, so you do not guess them.

### Several tokens at once: `resolveMany`

`resolveMany([a, b, c])` resolves several tokens in one call and returns a tuple typed position by position. The list must be a literal: the build reads it. A scope has the same method.

<<< @/../examples/new-api/resolve-many.ts#container

<<< @/../examples/new-api/resolve-many.ts#resolve-many

## Where the build checks `resolve`

The build checks every `resolve`, `resolveAll` and `resolveMany` call against the container it is called on. It must know which container that is without running your code.

It follows:

- the const assigned from `defineBuilderConfig`, also through an import or a property that holds it;
- the result of `createScope()` on such a const;
- a parameter, property, field or variable annotated `typeof` that const or scope (`box: typeof app`).

<<< @/../examples/new-api/receiver-typeof.ts

The build trusts the annotation. It does not check what the caller passes. The run time still throws for a token the container passed does not have.

Bind a scope to the data of the request, and resolve on the scope. This one is cut out of the [HTTP recipe](/recipes/node-http): `requests` is its container, `tenantRequest` and `hook` are two of its tokens, and `RequestHandle` is its own type.

<<< @/../examples/production-http/src/container.ts#bind

A receiver typed `Container` fails with `NEO_UNKNOWN_CONTAINER`: a parameter, a property, a class field, or the result of a function.

<<< @/../examples/new-api/errors/receiver-parameter.ts

<<< @/../examples/new-api/errors/receiver-property.ts

<<< @/../examples/new-api/errors/receiver-field.ts

<<< @/../examples/new-api/errors/receiver-function.ts

Resolve on the const or on its `createScope()` result, and pass the resolved service to the code that needs it.

With `validation: 'compatible'` in the plugin options, the build goes on and prints one warning for each receiver it cannot follow. The CLI and the editor stay strict.

<<< @/../examples/new-api/receiver-compatible.ts
