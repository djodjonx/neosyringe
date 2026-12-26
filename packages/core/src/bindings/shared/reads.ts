import type { NodeListRole, NodeRef, NodeRole, SyntaxKindName } from '../../compiler';
import { SYNTAX_KIND_NAMES } from './tables';

/** True for a file named as a library of the compiler is, `lib.<name>.d.ts`. The name alone does not make it one. */
export function hasLibFileName(fileName: string): boolean {
  return /(^|[\\/])lib\.[^\\/]+\.d\.ts$/i.test(fileName);
}

/** The value of a member of a compiler enum, or an error that names the member the compiler lacks. */
export function enumMember(owner: string, enumObject: object, name: string): number {
  const value: unknown = Reflect.get(enumObject, name);
  if (typeof value !== 'number') throw new Error(`${owner} has no member ${name}`);
  return value;
}

function isNodeLike(value: unknown): value is NodeRef {
  return typeof value === 'object' && value !== null && typeof Reflect.get(value, 'pos') === 'number';
}

/**
 * The child of a node read under one role. Both compilers name the property the same way, but for the default of a type
 * parameter: `defaultType` in the native one, `default` in the classic one.
 */
export function childOf(node: NodeRef, role: NodeRole): NodeRef | undefined {
  const child: unknown = Reflect.get(node, role) ?? (role === 'defaultType' ? Reflect.get(node, 'default') : undefined);
  return isNodeLike(child) ? child : undefined;
}

/** The children of a node read under one role; `[]` when the node has none. A native node list is iterable. */
export function childrenOf(node: NodeRef, role: NodeListRole): readonly NodeRef[] {
  const list: unknown = Reflect.get(node, role);
  if (typeof list !== 'object' || list === null || !(Symbol.iterator in list)) return [];
  return Array.from(list as Iterable<unknown>).filter(isNodeLike);
}

/** A boolean property of a node: `isTypeOnly`, `isExportEquals`, `isDeclarationFile`. */
export function flagProperty(node: NodeRef, name: string): boolean {
  return Reflect.get(node, name) === true;
}

/** A map from the number of each kind to its port name, built from the enum of the compiler that is loaded. */
export function kindNameTable(
  owner: string,
  kinds: object,
  aliases: Readonly<Partial<Record<SyntaxKindName, string>>>,
): { readonly names: ReadonlyMap<number, SyntaxKindName>; readonly numbers: ReadonlyMap<SyntaxKindName, number> } {
  const names = new Map<number, SyntaxKindName>();
  const numbers = new Map<SyntaxKindName, number>();
  for (const name of Object.keys(SYNTAX_KIND_NAMES) as SyntaxKindName[]) {
    const value = enumMember(owner, kinds, aliases[name] ?? name);
    names.set(value, name);
    numbers.set(name, value);
  }
  return { names, numbers };
}

/** A short text that changes when `parts` change. Not a security hash. */
export function revisionOf(parts: readonly string[]): string {
  let hash = 0x811c9dc5;
  for (const part of parts) {
    for (let index = 0; index < part.length; index += 1) {
      hash = Math.imul(hash ^ part.charCodeAt(index), 0x01000193) >>> 0;
    }
    hash = Math.imul(hash ^ 0x7c, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}
