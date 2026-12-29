/**
 * JSON-serializable subset of DependencyGraph — strips all TypeScript AST references.
 */
export interface SerializableGraph {
  containerId: string;
  containerName?: string;
  /** Variable name from source code — most readable identifier (e.g. `appContainer`). */
  exportedVariableName?: string;
  /**
   * Absolute path of the source file containing the container definition.
   * Relative to the working directory or the Vite root in exported pages and data.json.
   */
  sourceFileName?: string;
  /** Identity of this config. Never the container name. */
  containerKey?: string;
  nodes: SerializableNode[];
  roots: string[];
  /** Multi-registrations, map order then registration order. */
  multiNodes?: SerializableMultiRegistration[];
  /** Parent registrations borrowed by this container. `containerId` is the parent containerKey. */
  borrowedRegistrations?: SerializableBorrowedRegistration[];
  /**
   * Tokens a registration of this container asks for and nobody provides: no registration here, no parent. An optional
   * dependency is listed too. Absent in a graph written before this field: whether a parent provides a token is unknown.
   */
  unresolvedDependencies?: string[];
  /**
   * What a box calls a token written with type arguments (`Repo<Order>`), by token id: its id says `Repo` for every
   * argument. Held or not by this container. Absent when no token has any.
   */
  typeLabels?: Record<string, string>;
  /** Why each registration is kept, read from the analyzer. Absent when the graph recorded none. Causes and paths only: no size. */
  retention?: SerializableRetentionEntry[];
  /** The stable diagnostics of this container. Same `code` and `severity` as the CLI JSON and the LSP. */
  diagnostics?: SerializableDiagnostic[];
}

export interface SerializableRetentionEntry {
  registrationId: string;
  token: string;
  /** `root`, `eager`, `dependency-of`, `multi-contribution-of`, `open-parent`, `opaque-boundary` or `unreachable`. */
  cause: string;
  /** Simple names, root first. Empty when unreachable. */
  path: string[];
}

export interface SerializableDiagnostic {
  /** Stable machine contract. Absent only for errors that have no code yet. */
  code?: string;
  severity: 'error' | 'warning';
  message: string;
  file: string;
  line: number;
  column: number;
  type: string;
  containerId?: string;
  /** Name of the container `containerId` points to. */
  containerName?: string;
  /** Source file of that container. */
  containerFile?: string;
  token?: string;
  chain?: string[];
}

export interface SerializableMultiRegistration {
  /** Omitted when the registration has no id. */
  registrationId?: string;
  tokenId: string;
  lifecycle: 'singleton' | 'transient';
  type: 'explicit' | 'autowire' | 'parent' | 'factory' | 'value' | 'alias';
  dependencies: string[];
  optionalDependencies: string[];
  /** The name of the implementation class. Absent for a factory, a value and an anonymous default class. */
  providerName?: string;
}

export interface SerializableBorrowedRegistration {
  registrationId: string;
  tokenId: string;
  containerId: string;
}

/**
 * JSON-serializable subset of DependencyNode.
 */
export interface SerializableNode {
  tokenId: string;
  /** Present when the registration stamped an id. */
  registrationId?: string;
  /** `owned` or `borrowed`, when the analyzer set it. */
  ownership?: 'owned' | 'borrowed';
  lifecycle: 'singleton' | 'transient';
  type: 'explicit' | 'autowire' | 'parent' | 'factory' | 'value' | 'alias';
  dependencies: string[];
  optionalDependencies: string[];
}
