import type { IconName } from './map/html';
import { kindOf, noteOf } from './map/html';
import { errorsOf, type Band, type Family, type Item, type Model } from './map/model';
import { labelOf, sectionsOf } from './map/sections';
import type { PanelState, PanelTarget } from './panel/protocol';

/** A line of the tree beside the editor. */
export interface TreeNode {
  /** The same from one analysis to the next: the tree keeps what the reader opened. */
  id: string;
  label: string;
  note: string;
  tooltip?: string;
  icon?: IconName;
  /** An error stops it. */
  bad?: true;
  parent?: TreeNode;
  children: TreeNode[];
  /** Its children are shown until the reader closes it. */
  open?: true;
  target?: PanelTarget;
}

/** The containers of the workspace, their folders when they are big, and their services. */
export function treeOf(state: PanelState | undefined, model: Model): TreeNode[] {
  if (state === undefined) return [];
  const several = new Set(model.families.map(({ project }) => project)).size > 1;
  return [
    ...state.failures.map((failure): TreeNode => ({ id: `failure\n${failure.tsconfig}`, label: failure.name, note: 'could not be read', tooltip: failure.error, icon: 'error', bad: true, children: [], target: { container: '' } })),
    ...model.families.flatMap((family) => family.bands.filter((band) => !band.outside).map((band) => bandNode(band, family, several))),
  ];
}

function bandNode(band: Band, family: Family, several: boolean): TreeNode {
  const items = family.items.filter((item) => item.band === band.id);
  const causes = errorsOf(family).filter((cause) => cause.band === band.id);
  const stopped = new Set(causes.flatMap((cause) => family.items.find(({ id }) => id === cause.item)?.users ?? []));
  const errors = causes.length;
  const count = items.filter((item) => item.state === 'registered').length;
  const node: TreeNode = {
    id: band.id,
    label: band.name,
    note: [band.title ?? '', several ? family.project : '', errors > 0 ? `${errors} error${errors === 1 ? '' : 's'}` : count.toLocaleString('en')].filter((part) => part !== '').join(', '),
    children: [],
    open: true,
    target: { container: band.id },
  };
  if (errors > 0) node.bad = true;
  const itemNode = (item: Item, parent: TreeNode): TreeNode => ({
    id: item.id,
    label: item.name,
    note: noteOf(item),
    icon: kindOf(item),
    ...(item.dir === '' ? {} : { tooltip: `${item.name}\n${item.dir}` }),
    ...(item.state === 'missing' || stopped.has(item.id) ? { bad: true as const } : {}),
    parent,
    children: [],
    target: { container: item.band, registration: item.id.slice(item.band.length + 1) },
  });
  node.children = items.filter((item) => item.state === 'missing').map((item) => itemNode(item, node));
  const own = items.filter((item) => item.state === 'registered');
  if (family.small) {
    node.children.push(...own.map((item) => itemNode(item, node)));
    return node;
  }
  const sections = sectionsOf(band.id, family.items);
  for (const section of sections) {
    const { name, above } = labelOf(section, sections);
    const folder: TreeNode = { id: `${section.id}\n/`, label: name, note: [above, section.items.length.toLocaleString('en')].filter((part) => part !== '').join(', '), tooltip: section.path, parent: node, children: [] };
    folder.children = section.items.map((item) => itemNode(item, folder));
    node.children.push(folder);
  }
  return node;
}
