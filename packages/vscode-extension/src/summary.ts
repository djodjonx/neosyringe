import { errorsOf, type Model } from './map/model';
import type { PanelContainer, PanelState } from './panel/protocol';

const counted = (count: number, word: string): string => `${count.toLocaleString('en')} ${word}${count === 1 ? '' : 's'}`;

/** What the status bar says, or `undefined` when there is nothing to say: no container, no failure. */
export function statusOf(state: PanelState | undefined, model: Model): { text: string; bad: boolean } | undefined {
  if (state === undefined) return undefined;
  const errors = model.families.reduce((sum, family) => sum + errorsOf(family).length, 0);
  if (errors > 0) return { text: `NeoSyringe: ${counted(errors, 'error')}`, bad: true };
  if (state.failures.length > 0) return { text: `NeoSyringe: ${counted(state.failures.length, 'project')} not read`, bad: true };
  if (state.problem !== undefined) return undefined;
  const containers = state.projects.reduce((sum, project) => sum + project.containers.length, 0);
  return containers === 0 ? undefined : { text: `NeoSyringe: ${counted(containers, 'container')}`, bad: false };
}

/** What the line above a container says. */
export function lensOf(container: PanelContainer, model: Model): string {
  const services = new Set(container.registrations.map(({ token }) => token)).size;
  const errors = model.familyOf.get(container.id)?.causes.filter((cause) => cause.severity === 'error' && cause.band === container.id).length ?? 0;
  const parent = container.parent === undefined ? undefined : model.bands.get(container.parent)?.name;
  return [counted(services, 'service'), parent === undefined ? '' : `child of ${parent}`, errors === 0 ? '' : counted(errors, 'error')].filter((part) => part !== '').join(', ');
}
