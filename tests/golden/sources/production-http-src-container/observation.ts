import { observationChannel } from '@djodjonx/neosyringe';
import type { ObservationChannel, ObservationSink, ObservationSnapshot, ObserveOptions } from '@djodjonx/neosyringe';

/** What the pilot needs of a scope or a container: the two members a build with the `observation` option adds. */
export interface ObservationTarget {
  observe?(sink: ObservationSink, options?: ObserveOptions): () => void;
  stateSnapshot?(): ObservationSnapshot;
}

// #region observation
/**
 * Forwards the events of the tree `target` belongs to into `channel` (a Node `diagnostics_channel` channel, or any object
 * with `publish`). Returns the function that stops it. A build without the `observation` option has no `observe`: nothing
 * is forwarded, and the returned function does nothing.
 */
export function attachObservation(target: ObservationTarget, channel: ObservationChannel): () => void {
  const stop = target.observe?.(observationChannel(channel));
  return stop ?? ((): void => {});
}

/**
 * The scopes made by `createScope()` and not destroyed yet, from the snapshot of the tree, `excluding` the scopes the caller
 * holds itself (the scope it reads through). `undefined` when the build has no observation.
 *
 * The snapshot is the only count the container keeps: its events are `construct`, `initialize` and `dispose`, none marks
 * the creation or the end of a scope.
 */
export function activeScopes(target: ObservationTarget, excluding = 0): number | undefined {
  const snapshot = target.stateSnapshot?.();
  return snapshot === undefined ? undefined : snapshot.activeScopes - excluding;
}
// #endregion observation
