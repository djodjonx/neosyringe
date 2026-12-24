import { withIds, type PanelContainer, type PanelProject, type PanelTarget, type Place } from './protocol';

/**
 * What the panel opens on for a cursor at `offset` of `file`: the registration that holds it, else the container, else the
 * service whose class is declared there, else the container or the first service of the file.
 */
export function targetAt(projects: readonly PanelProject[], file: string, offset?: number): PanelTarget | undefined {
  const name = file.replaceAll('\\', '/');
  const containers = projects.flatMap((project) => project.containers);
  const at = offset ?? -1;
  return registrationAt(containers, name, at)
    ?? containerAt(containers, name, at)
    ?? classAt(containers, name, at)
    ?? firstOf(containers, name);
}

const same = (left: string, right: string): boolean => left.replaceAll('\\', '/') === right;

/** The end counts: a cursor after the closing brace is still on the registration. */
const holds = (place: Place | undefined, file: string, offset: number): boolean =>
  place !== undefined && same(place.file, file) && offset >= place.start && offset <= place.end;

function registrationAt(containers: readonly PanelContainer[], file: string, offset: number): PanelTarget | undefined {
  for (const container of containers) {
    for (const [registration, { place }] of withIds(container)) {
      if (holds(place, file, offset)) return { container: container.id, registration };
    }
  }
  return undefined;
}

function containerAt(containers: readonly PanelContainer[], file: string, offset: number): PanelTarget | undefined {
  const found = containers.find((container) => holds(container.place, file, offset));
  return found && { container: found.id };
}

/** The class that starts last before the cursor. The analysis gives no end of a class: a file of one class has no doubt. */
function classAt(containers: readonly PanelContainer[], file: string, offset: number): PanelTarget | undefined {
  let best: { start: number; target: PanelTarget } | undefined;
  for (const { container, registration, start } of classesOf(containers, file)) {
    if (start <= offset && (best === undefined || start > best.start)) best = { start, target: { container, registration } };
  }
  return best?.target;
}

function firstOf(containers: readonly PanelContainer[], file: string): PanelTarget | undefined {
  const declared = containers.find((container) => same(container.place.file, file));
  if (declared !== undefined) return { container: declared.id };
  const [first] = classesOf(containers, file).sort((left, right) => left.start - right.start);
  return first && { container: first.container, registration: first.registration };
}

function classesOf(containers: readonly PanelContainer[], file: string): Array<{ container: string; registration: string; start: number }> {
  return containers.flatMap((container) => withIds(container).flatMap(([registration, { providerPlace }]) =>
    providerPlace !== undefined && same(providerPlace.file, file) ? [{ container: container.id, registration, start: providerPlace.start }] : []));
}

/** A cursor in the indent of a line, or after its last comma, is on what the line holds. */
export function onLine(text: string, offset: number): number {
  const start = text.slice(0, offset).lastIndexOf('\n') + 1;
  const end = text.indexOf('\n', offset);
  const line = text.slice(start, end === -1 ? undefined : end);
  const held = line.replace(/[\s,;]+$/, '');
  if (held === '') return offset;
  return Math.min(Math.max(offset, start + line.length - line.trimStart().length), start + held.length);
}
