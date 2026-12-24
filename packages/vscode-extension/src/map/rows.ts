import type { Folder } from './folders';
import type { Family, Item } from './model';

/** One line of the picture: a service, a folder of services, or a service nobody registers. */
export interface Row {
  id: string;
  band: string;
  /** The service of the row, when it is one. */
  item?: Item;
  folder?: Folder;
}

export interface Link {
  from: string;
  to: string;
  /** The number of dependencies the arc stands for. */
  count: number;
}

export interface Picture {
  rows: Row[];
  /** The widest first. */
  links: Link[];
  /** How many of `links` are drawn when nothing is selected. */
  drawn: number;
}

export function pictureOf(_family: Family): Picture {
  return { rows: [], links: [], drawn: 0 };
}

export function widthOf(_link: Link, _links: readonly Link[], _small: boolean): number {
  return 0;
}

export function near(_links: readonly Link[], _id: string): Map<string, { asks: number; gives: number }> {
  return new Map();
}
