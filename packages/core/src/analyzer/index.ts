// The public surface of `@djodjonx/neosyringe-core/analyzer`: one name per line of scripts/ci/lib/core-exports.json.
// Add a name here and to that file together; tests/ci/core-exports.test.ts compares the two.
export { Analyzer } from './Analyzer';
export type { AnalysisContext } from '../model/analysisContext';
export type { AnalysisError, DependencyGraph, DependencyNode, DiagnosticCode, SourceOrigin, SourceRewrite, ValidationMode } from './types';
export { CollisionRegistry } from './shared/artifactIdentity';
export { TokenResolverService } from './shared/TokenResolverService';
export { formatUnsupportedMarker, resolveNeoMarker, unresolvedMarkerCall } from './shared/markerProvenance';
export { NeoTokenError } from './errors/NeoTokenError';
export { UnsupportedContainerShapeError } from './errors/registrationErrors';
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
export { collectResolutionUsages, textCallsResolve } from './collectors/resolutionUsages';
export { toTsDiagnostic } from './tsDiagnostic';
export { snapshotFor } from './snapshot';
export { reservedNamesOf } from './reservedNames';
export { collectTokenEntries } from './tokensManifestEntries';
export { projectReferencesMessage, referenceListing, resolveProjectConfig } from '../resolveProjectConfig';
