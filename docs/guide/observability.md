# Observability

A container can tell you what it is doing: when each service was built and how long it took, which step of `initialize()` is running, which disposal failed. It is a build option, off by default. A build without it has no observation code, no `observe()` member and reads no clock.

## Turn it on

```js
// vite.config.js
import { defineConfig } from 'vite';
import { neoSyringePlugin } from '@djodjonx/neosyringe-plugin';

export default defineConfig({ plugins: [neoSyringePlugin.vite({ observation: true })] });
```

The option is `observation`. It is its own switch: it does not turn on `debug` or `testOverrides`. It is allowed when `NODE_ENV` is `production`, because production is what it is for. It is fixed at build time. The ts-patch transformer reads the same key.

## Subscribe

A container built with the option has two members, `observe(sink, options?)` and `stateSnapshot()`. TypeScript cannot see the build option, so both are optional on the type: write `observe?.` and `stateSnapshot?.`. Without the option they are `undefined`. Both profiles have them.

<<< @/../examples/new-api/observability.ts#container

<<< @/../examples/new-api/observability.ts#subscribe

- A sink sees the events of the whole tree: the container and every scope made from it, also when it subscribed through a scope.
- `stop()` unsubscribes. `destroy()` also lets go of the sinks taken through that container or scope.
- A sink runs inside the operation it observes, so keep it fast. It must not call back into the container. What it throws is ignored.
- Each operation has a `start` and an `end`, with `outcome` `ok` or `error`, and a duration in milliseconds. An event holds scalars only: no service, no token object, no message, no stack.

## The state snapshot

`stateSnapshot()` answers a new object of scalars each time, to find a container that is stuck: its `state`, the counters `constructs`, `initializes`, `disposes`, `failures` and `cancellations`, `activeScopes`, and `inFlight` per phase. A value of `inFlight` that stays above zero is what is stuck. The counters move whether or not a sink is subscribed.

## Send the events to a trace system

The package has no tracing SDK. `observationChannel(channel)` forwards each event, as it is, to anything with `publish(message)`. A Node `diagnostics_channel` channel is one.

<<< @/../examples/new-api/observability.ts#trace

An OpenTelemetry bridge is a subscriber of that channel, in your application. It turns the `start` and `end` pair into a span, and the `registrationId` and `phase` into attributes. Keep it bounded and release it on shutdown.

## What it does not do

It sends nothing over a network. A container with a `useContainer` parent reports its own operations only: the parent reports through its own `observe()`.

The fields, the phases, the clock, the counters and the size of the generated code are in [Types](/api/types#observation-events-and-the-state-snapshot).
