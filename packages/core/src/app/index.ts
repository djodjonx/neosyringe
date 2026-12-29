// The public surface of `@djodjonx/neosyringe-core/app`: one name per line of scripts/ci/lib/core-exports.json.
// Add a name here and to that file together; tests/ci/core-exports.test.ts compares the two.
export { planFileTransform } from './planFileTransform';
export type { FilePlan, PlanInput, PlanOptions, PlannedSource, TransformState } from './planFileTransform';
export type { PlannedCopy, PlannedEdit, SourceEdit, UsedTokenEntry } from '../model/sourceEdit';
export { NEO_MARKER_NAMES } from '../analyzer/shared/markerProvenance';
export { cloneGraph } from './cloneGraph';
export { assertNoOverlappingContainerEdits, copiesToSegments } from './copies';
export { blockingErrors, isResolutionUsageError } from './blockingErrors';
export { checkScopeTypes } from './scopeTypeErrors';
export type { ScopeTypeError, ScopeTypes } from './scopeTypeErrors';
export { tokenLabel } from '../model/tokenName';
