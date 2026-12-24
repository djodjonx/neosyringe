import type { PanelContainer, PanelDiagnostic, PanelRegistration, PanelState } from '../panel/protocol';

/** One line of the map: a registration, a token nobody provides, or a token of a parent the project does not declare. */
export interface Item {
  id: string;
  name: string;
  /** The class that answers, when it is not the token itself. */
  provider?: string;
  band: string;
  state: 'registered' | 'missing' | 'outside';
  registration?: PanelRegistration;
  /** The folders of the file it belongs to, relative to the project. */
  dir: string;
  needs: string[];
  users: string[];
  /** The names of the optional dependencies nobody provides. */
  absent: string[];
}

/** A container of the picture. `outside` holds what comes from a parent the project does not declare. */
export interface Band {
  id: string;
  name: string;
  parent?: string;
  container?: PanelContainer;
  outside?: true;
}

/** What went wrong once, however many diagnostics it gives. */
export interface Cause {
  id: string;
  severity: 'error' | 'warning';
  /** The missing service the cause is about. */
  item?: string;
  band?: string;
  diagnostics: PanelDiagnostic[];
}

/** The containers linked by `useContainer`, children first: one picture. */
export interface Family {
  id: string;
  name: string;
  project: string;
  bands: Band[];
  items: Item[];
  causes: Cause[];
  /** Every service has its own row. */
  small: boolean;
}

export interface Model {
  families: Family[];
  items: Map<string, Item>;
  bands: Map<string, Band>;
  familyOf: Map<string, Family>;
}

/** The number of services drawn one by one. Above it a row is a folder. */
export const SMALL = 40;

export const itemId = (container: string, registration: string): string => `${container}\n${registration}`;
export const missingId = (container: string, token: string): string => `${container}\n?${token}`;

/** The model of what the analysis found. Nothing yet. */
export function modelOf(_state: Pick<PanelState, 'projects'>): Model {
  return { families: [], items: new Map(), bands: new Map(), familyOf: new Map() };
}

export function reach(_model: Model, _id: string, _key: 'needs' | 'users'): Set<string> {
  return new Set();
}

export function chain(_model: Model, _from: string, _to: string): { ids: string[]; ways: number } | undefined {
  return undefined;
}
