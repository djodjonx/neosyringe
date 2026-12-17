import * as ts from 'typescript';
import { memberKindOf } from '../../src/generator/memberNames';

/**
 * The per-service members of a generated container, by kind, whatever the debug flag wrote their names with: the readable
 * prefix of the flag-on build, or the kind a short name carries (`memberKindOf`).
 */
export type MemberKind = 'factory' | 'direct' | 'read' | 'list' | 'raw' | 'policy';

const READABLE_PREFIXES: ReadonlyArray<readonly [string, MemberKind]> = [
  ['_neoRaw_', 'raw'],
  ['__neoPolicy_', 'policy'],
  ['__neoRead_', 'policy'],
  ['create_', 'factory'],
  ['_direct_', 'direct'],
  ['_get_', 'read'],
  ['_list_', 'list'],
];

/** What a member name is, `undefined` for a fixed member. */
export function kindOfMember(name: string): MemberKind | undefined {
  const short = memberKindOf(name);
  if (short !== undefined) return short;
  return READABLE_PREFIXES.find(([prefix]) => name.startsWith(prefix))?.[1];
}

export interface Member {
  name: string;
  kind: MemberKind;
  /** The text of the member, name included. */
  text: string;
}

/** The per-service members of every container class of `code`, in source order. Fields and methods, static or not. */
export function perServiceMembers(code: string): Member[] {
  const file = ts.createSourceFile('generated.ts', code, ts.ScriptTarget.ES2022, true);
  const found: Member[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isClassDeclaration(node) && node.name?.text.startsWith('NeoContainer') === true) {
      for (const member of node.members) {
        const name = member.name;
        if (name === undefined || !(ts.isIdentifier(name) || ts.isStringLiteral(name))) continue;
        const kind = kindOfMember(name.text);
        if (kind !== undefined) found.push({ name: name.text, kind, text: member.getText(file) });
      }
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

/** The members of one kind, methods only (a policy has a field and two methods per declaration). */
export function membersOf(code: string, kind: MemberKind): Member[] {
  return perServiceMembers(code).filter((member) => member.kind === kind);
}

function escaped(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * The member the dispatch row of a token calls, whatever the name: the linear `if (token === key) return this.X();` or the
 * shared table `.set(key, Class.prototype.X)`. `key` is the key expression as the output writes it.
 */
export function rowAccessor(code: string, key: string): string | undefined {
  const linear = new RegExp(`token === ${escaped(key)}\\) return this\\.([\\w$]+)\\(\\)`).exec(code);
  if (linear?.[1] !== undefined) return linear[1];
  return new RegExp(`\\.set\\(${escaped(key)}, [\\w$.]+\\.prototype\\.([\\w$]+)\\)`).exec(code)?.[1];
}

/** The per-service member called `name`, with its text. */
export function memberNamed(code: string, name: string): Member | undefined {
  return perServiceMembers(code).find((member) => member.name === name);
}
