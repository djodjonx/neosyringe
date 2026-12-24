/**
 * What the worker, the extension host and the page say to each other. Plain data only: it crosses a worker thread and the
 * message channel of a webview. No import: the page is bundled for the browser from here.
 */

/** A range of a file: UTF-16 offsets into the text the analysis read. */
export interface Place {
  file: string;
  start: number;
  end: number;
}

/** How a service was registered. `input` is a value `createScope()` receives. */
export type RegistrationKind = 'class' | 'factory' | 'value' | 'alias' | 'input';

export interface PanelRegistration {
  /** The token id of the analysis: what `needs` names. */
  token: string;
  /** The token as its author wrote it: no hash, no prefix. */
  name: string;
  kind: RegistrationKind;
  tokenKind: 'class' | 'interface' | 'property';
  lifecycle: 'singleton' | 'transient';
  async?: true;
  /** One of several registrations of its token. */
  multi?: true;
  /** The class that answers, when it is not the token itself. */
  provider?: string;
  /** Where the class that answers is declared. */
  providerPlace?: { file: string; start: number };
  /** The file the service belongs to, relative to the project root: the one of its class, else the one of its registration. */
  source: string;
  needs: string[];
  /** The part of `needs` the constructor accepts without a provider. */
  optional: string[];
  place?: Place;
  /** The 1-based line `place` starts on. */
  line?: number;
  /** The registration as it is written, cut at `TEXT_LIMIT` characters. */
  text?: string;
}

export interface PanelDiagnostic {
  code?: string;
  severity: 'error' | 'warning';
  /** The words of the analyzer, unchanged. */
  message: string;
  /** The fix the analyzer proposes, unchanged. */
  hint?: string;
  /** The token id the diagnostic is about. */
  token?: string;
  /** The tokens from the consumer to the cause. */
  chain: string[];
  place: Place;
  /** 1-based. */
  line: number;
}

export interface PanelContainer {
  /** The same from one analysis to the next while the variable keeps its name and its file. */
  id: string;
  name: string;
  /** The variable the container is assigned to, when `name` is another one. */
  variable?: string;
  place: Place;
  /** The 1-based line `place` starts on. */
  line?: number;
  /** The `id` of the container `useContainer` names, when the project declares it. */
  parent?: string;
  registrations: PanelRegistration[];
  /** The tokens a parent provides. */
  inherited: string[];
  /** The tokens asked for that nobody provides, the optional ones included. */
  unresolved: string[];
  diagnostics: PanelDiagnostic[];
}

export interface PanelProject {
  tsconfig: string;
  name: string;
  containers: PanelContainer[];
  /** The diagnostics no container owns: a partial configuration, a `resolve()` call. */
  diagnostics: PanelDiagnostic[];
}

export interface PanelFailure {
  tsconfig: string;
  /** Relative to the workspace. */
  name: string;
  error: string;
}

/** Everything the page shows. The page keeps no other data. */
export interface PanelState {
  projects: PanelProject[];
  failures: PanelFailure[];
  /** Why there was no analysis at all: no folder, a worker that stopped. */
  problem?: string;
}

/** A page the host asks for: a service, or a container. */
export interface PanelTarget {
  container: string;
  registration?: string;
}

export type HostMessage =
  | { command: 'state'; state: PanelState; target?: PanelTarget }
  | { command: 'analysing' }
  | { command: 'select'; target: PanelTarget };

export type PageMessage =
  | { command: 'ready' }
  | { command: 'refresh' }
  /** What the reader looks at now: the tree beside the editor follows. */
  | { command: 'selected'; container: string; registration?: string }
  | { command: 'openFile'; path: string; start?: number; end?: number }
  | { command: 'generated'; container: string; registration: string };

/** The id of a registration in its container. Stable while the token keeps its declaration and its rank. */
export function registrationId(registration: Pick<PanelRegistration, 'token'>, rank: number): string {
  return rank === 0 ? registration.token : `${registration.token}#${rank}`;
}

/** The registrations of a container with their ids, in order: a multi token has one per registration. */
export function withIds(container: Pick<PanelContainer, 'registrations'>): Array<[string, PanelRegistration]> {
  const seen = new Map<string, number>();
  return container.registrations.map((registration) => {
    const rank = seen.get(registration.token) ?? 0;
    seen.set(registration.token, rank + 1);
    return [registrationId(registration, rank), registration];
  });
}

/** The name of a token id for a person: `Pool_6b3ae089` is `Pool`, `PropertyToken:Pool.url_099e907f` is `Pool.url`. */
export function nameOfToken(token: string): string {
  const inner = /useInterface<([^>]+)>/.exec(token)?.[1] ?? token;
  return inner.replace(/_[a-f0-9]{6,12}$/i, '').replace(/^PropertyToken:/, '');
}
