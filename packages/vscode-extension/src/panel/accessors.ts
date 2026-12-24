import { nameOfToken, withIds, type PanelContainer, type PanelTarget } from './protocol';

/** The method of a generated container that gives one service. Its name says nothing (`$b`): its body names the token. */
export interface Accessor {
  /** The rank of its container in the file. */
  container: number;
  method: string;
  /** Where the method starts in the text. */
  at: number;
  /** The token as the code writes it: a class, or the text of an interface token. */
  token: string;
}

const CONTAINER = /^class NeoContainer_\w+ /gm;
const METHOD = /^ {2}private ([$\w]+)\(\)[^\n]*\{\n([\s\S]*?)^ {2}\}/gm;

function containersOf(text: string): number[] {
  return [...text.matchAll(CONTAINER)].map((match) => match.index);
}

const rankAt = (starts: readonly number[], offset: number): number => starts.filter((start) => start <= offset).length - 1;

export function accessorsOf(text: string): Accessor[] {
  const starts = containersOf(text);
  return [...text.matchAll(METHOD)].flatMap(({ index, 1: method = '', 2: body = '' }) => {
    const [, written] = /\.notifyResolve\(("[^"]*"|[$\w.]+),/.exec(body) ?? [];
    const container = rankAt(starts, index);
    return written === undefined || container < 0 ? [] : [{ container, method, at: index + 2, token: written.replaceAll('"', '') }];
  });
}

/** Each call of an accessor with the accessor: `this.$b()` in the constructor call of a service that needs it. */
export function callsOf(text: string, accessors: readonly Accessor[]): Array<{ start: number; end: number; to: Accessor }> {
  const starts = containersOf(text);
  const known = new Map(accessors.map((accessor) => [`${accessor.container} ${accessor.method}`, accessor]));
  return [...text.matchAll(/\bthis\.([$\w]+)\(\)/g)].flatMap(({ index, 0: call, 1: method = '' }) => {
    const to = known.get(`${rankAt(starts, index)} ${method}`);
    return to === undefined ? [] : [{ start: index + 'this.'.length, end: index + call.length, to }];
  });
}

/** The service an accessor gives. `containers`: the ones of the file, in the order of the file. */
export function serviceOf({ container, token }: Accessor, containers: readonly PanelContainer[]): PanelTarget | undefined {
  const owner = containers[container];
  const found = owner && withIds(owner).find(([, registration]) => registration.token === token || (registration.tokenKind === 'class' && registration.name === token));
  return owner && found && { container: owner.id, registration: found[0] };
}

export const nameOf = ({ token }: Accessor): string => nameOfToken(token);

/** The containers of a file in the order they are written. */
export function inFile(containers: readonly PanelContainer[], file: string): PanelContainer[] {
  const name = file.replaceAll('\\', '/');
  return containers.filter(({ place }) => place.file.replaceAll('\\', '/') === name).sort((left, right) => left.place.start - right.place.start);
}
