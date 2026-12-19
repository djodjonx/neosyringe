// The graph model lives in `model/graph.ts`. This path keeps its names.
export * from '../model/graph';
export type {
  AnalysisResult,
  AnyGraph,
  ConfigCollection,
  ConfigGraph,
  ConstructorDiagnostic,
  ConstructorSignature,
  InjectionInfo,
  LocatedError,
  LocatedGraph,
  RejectedBuilder,
} from './shared/plainFacts';
export type { AnalysisContext } from '../model/analysisContext';
