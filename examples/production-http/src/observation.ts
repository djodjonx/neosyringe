import type { ObservationChannel, ObservationSink, ObservationSnapshot, ObserveOptions } from '@djodjonx/neosyringe';

// Stub for the red run: the exact signatures of observation.ts, nothing is forwarded and nothing is counted.

export interface ObservationTarget {
  observe?(sink: ObservationSink, options?: ObserveOptions): () => void;
  stateSnapshot?(): ObservationSnapshot;
}

// #region observation
export function attachObservation(_target: ObservationTarget, _channel: ObservationChannel): () => void {
  return (): void => {};
}

export function activeScopes(_target: ObservationTarget, _excluding = 0): number | undefined {
  return undefined;
}
// #endregion observation
