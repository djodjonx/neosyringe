import type { PanelContainer, PanelProject } from './protocol';

const placeOf = ({ place }: PanelContainer): string => `${place.file.replaceAll('\\', '/')}\n${place.start}`;

/**
 * Two projects of a workspace often read the same files (`tsconfig.json` and `tsconfig.test.json`). A container is shown
 * once: from the project that knows the most containers linked to it, else from the first one.
 */
export function distinct(projects: readonly PanelProject[]): PanelProject[] {
  const families = projects.flatMap((project) => familiesOf(project.containers).map((containers) => ({ project, containers })));
  const shown = new Set<string>();
  const kept = new Set<PanelContainer>();
  // The sort keeps the order of the projects between two families of one size.
  for (const { containers } of [...families].sort((left, right) => right.containers.length - left.containers.length)) {
    if (containers.every((container) => shown.has(placeOf(container)))) continue;
    for (const container of containers) {
      shown.add(placeOf(container));
      kept.add(container);
    }
  }
  return projects.flatMap((project) => {
    const containers = project.containers.filter((container) => kept.has(container));
    return containers.length === 0 ? [] : [{ ...project, containers }];
  });
}

/** The containers linked by `useContainer`, whatever the direction. */
function familiesOf(containers: readonly PanelContainer[]): PanelContainer[][] {
  const byId = new Map(containers.map((container) => [container.id, container]));
  const families = new Map<string, PanelContainer[]>();
  for (const container of containers) {
    const seen = new Set<string>();
    let root = container;
    for (let up = byId.get(container.parent ?? ''); up !== undefined && !seen.has(up.id); up = byId.get(up.parent ?? '')) {
      seen.add(up.id);
      root = up;
    }
    families.set(root.id, [...(families.get(root.id) ?? []), container]);
  }
  return [...families.values()];
}
