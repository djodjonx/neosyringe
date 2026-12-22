// The public surface of `@djodjonx/neosyringe-core/analyzer`: one name per line of scripts/ci/lib/core-exports.json.
// This file is in the `bindings` layer: a name that takes a classic program, checker or node comes from `bindings/`.
// Add a name here and to that file together; tests/ci/core-exports.test.ts compares the two.
export {
  Analyzer,
  TokenResolverService,
  UnsupportedContainerShapeError,
  collectResolutionUsages,
  collectTokenEntries,
  formatUnsupportedMarker,
  reservedNamesOf,
  resolveNeoMarker,
  snapshotFor,
  unresolvedMarkerCall,
} from '../bindings/classicEntries';
export type { AnalysisContext } from '../model/analysisContext';
export type { AnalysisError, DependencyGraph, DependencyNode, DiagnosticCode, SourceOrigin, SourceRewrite, ValidationMode } from './types';
export { CollisionRegistry } from './shared/artifactIdentity';
export { NeoTokenError } from './errors/NeoTokenError';
export {
  attributeErrors,
  containerLookupFor,
  containerLookupOf,
  stableSeverityOf,
  toStableDiagnostic,
  type ContainerLookup,
} from './errors/stableDiagnostic';
export { buildRetentionReport, explainRetention, retentionEntries, type ExplainResult } from './errors/retentionReport';
export { fixHintOfError, formatDiagnostic, toActionableDiagnostic } from './errors/actionableDiagnostic';
export { textCallsResolve } from './collectors/resolutionUsages';
export { projectReferencesMessage, referenceListing, resolveProjectConfig, toTsDiagnostic } from '../resolveProjectConfig';
