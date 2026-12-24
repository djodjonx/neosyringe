import type { PanelContainer, PanelDiagnostic, PanelProject, PanelRegistration, PanelState } from '../../src/panel/protocol';

/** A registration as the worker gives it. `source` is a file: its folder is the folder of the service. */
export function reg(name: string, needs: string[] = [], more: Partial<PanelRegistration> = {}): PanelRegistration {
  return {
    token: name,
    name,
    kind: 'class',
    tokenKind: 'class',
    lifecycle: 'singleton',
    source: `src/${name}.ts`,
    needs,
    optional: [],
    place: { file: '/w/src/container.ts', start: 10, end: 20 },
    text: `{ token: ${name} }`,
    ...more,
  };
}

export function box(name: string, registrations: PanelRegistration[], more: Partial<PanelContainer> = {}): PanelContainer {
  return { id: name, name, place: { file: '/w/src/container.ts', start: 0, end: 100 }, registrations, inherited: [], unresolved: [], diagnostics: [], ...more };
}

export function missing(token: string, consumer: string, more: Partial<PanelDiagnostic> = {}): PanelDiagnostic {
  return {
    code: 'NEO_MISSING_PROVIDER',
    severity: 'error',
    message: `Missing injection: '${token}' required by '${consumer}' is not registered in this builder nor its parents/extends`,
    hint: `Register '${token}' in the same container as '${consumer}', in a parent container (useContainer) or in an extended partial.`,
    token,
    chain: [consumer, token],
    place: { file: '/w/src/container.ts', start: 10, end: 20 },
    line: 3,
    ...more,
  };
}

export function stateOf(containers: PanelContainer[], more: Partial<PanelProject> = {}): PanelState {
  return { projects: [{ tsconfig: '/w/tsconfig.json', name: 'shop', containers, diagnostics: [], ...more }], failures: [] };
}

/** `count` services in `folders` folders, each needing the next one: a container too big for one row per service. */
export function bigContainer(name: string, count: number, folders: number): PanelContainer {
  return box(name, Array.from({ length: count }, (_, index) =>
    reg(`Service${index}`, index + 1 < count ? [`Service${index + 1}`] : [], { source: `src/area${index % folders}/service${index}.ts` })));
}
