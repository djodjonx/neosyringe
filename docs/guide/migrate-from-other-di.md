# Migrate from another DI library

Keep your tsyringe or InversifyJS container. NeoSyringe reads from it through `useContainer`, and you move services one at a time.

## With tsyringe

### 1. Keep your container

<<< @/../examples/migrate/tsyringe/container.ts#legacy

### 2. Declare what it provides

`declareContainerTokens` lists the classes the old container serves. Keep the call in a `const`. The build rejects a class that is neither declared nor registered, and a declared class registered again.

<<< @/../examples/migrate/tsyringe/container.ts#declare

### 3. Bridge and extend

Pass the list to `useContainer`. `appContainer.resolve(AuthService)` then returns the tsyringe instance.

A NeoSyringe constructor can take a declared class, here `AuthService`: it receives the old container's instance, and NeoSyringe never closes it. A factory `dependencies` entry and a `useExisting` alias read it too.

A declared interface needs a factory: the old container has no key for it. Take it out of the declaration, and register it with a factory that reads the old container, as `UserRepository` below. The build refuses a constructor that takes a declared interface, a generic class instance (`Repo<User>`), or a class that no module exports.

<<< @/../examples/migrate/tsyringe/container.ts#bridge

### 4. Use it

<<< @/../examples/migrate/tsyringe/container.ts#run

## With InversifyJS

The steps are the same. InversifyJS reads with `get`, and NeoSyringe calls `resolve`: wrap the container once.

<<< @/../examples/migrate/inversify/container.ts#legacy

<<< @/../examples/migrate/inversify/container.ts#declare

<<< @/../examples/migrate/inversify/container.ts#bridge

<<< @/../examples/migrate/inversify/container.ts#run

## Move services in phases

Put the old container in its own file, so you can delete it at the end. Each phase builds and runs on its own.

<<< @/../examples/migrate/tsyringe/phases.ts#services

### Phase 1: bridge everything

<<< @/../examples/migrate/tsyringe/phases.ts#phase-1

### Phase 2: new services in NeoSyringe

<<< @/../examples/migrate/tsyringe/phases.ts#phase-2

### Phase 3: move one service at a time

<<< @/../examples/migrate/tsyringe/phases.ts#phase-3

### Phase 4: drop the bridge

<<< @/../examples/migrate/tsyringe/phases.ts#phase-4

Before you delete a registration from the old container, resolve the service from both containers and compare the values.

[How it works](./how-it-works.md) shows what the build generates. [Upgrading](./upgrading.md) lists what changes between releases.
