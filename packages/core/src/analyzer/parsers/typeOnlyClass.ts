import type { NodeRef, Semantics, SourceFileRef, SymbolRef, Syntax } from '../../compiler';
import type { ModuleExports } from '../shared/moduleExports';
import type { NameReads } from '../shared/TokenResolverService';

/** The error of a class a registration names by a name that holds no value, at the registration. */
export interface TypeOnlyRefusal<R> {
  type: 'unsupported';
  code: 'NEO_TOKEN_UNSUPPORTED';
  message: string;
  node: R;
  sourceFile: SourceFileRef;
  context: { reason: 'type-only-class' };
}

/**
 * #582: the class a registration names (token, provider, dependency) by a name that holds no value: a link of the way to
 * the class is imported or re-exported as a type only. Generated code cannot read such a name. `N` is the compiler's
 * expression, which this file never looks into.
 */
export class TypeOnlyClasses<N extends NodeRef> {
  constructor(
    private readonly syntax: Syntax,
    private readonly semantics: Semantics,
    private readonly names: NameReads<N>,
    private readonly exports: ModuleExports,
  ) {}

  /** The refusal of `written`, `undefined` when it names a value or a token that is no class. */
  refusal<R>(written: N, registration: R, sourceFile: SourceFileRef): TypeOnlyRefusal<R> | undefined {
    const held = this.heldBy(written);
    if (this.names.namesNoClass(held)) return undefined;
    // The written name too: it may be the type-only import of a const, and a class expression ends the way on no name.
    const name = this.typeOnlyName(held) ?? this.typeOnlyName(this.names.unwrap(written));
    if (name === undefined) return undefined;
    return {
      type: 'unsupported',
      code: 'NEO_TOKEN_UNSUPPORTED',
      message: `NEO_TOKEN_UNSUPPORTED: type-only-class '${name}' is imported as a type only, so this name holds no class at run time.`,
      node: registration,
      sourceFile,
      context: { reason: 'type-only-class' },
    };
  }

  /** The last expression the value of `node` comes from: a const that holds a class, also a member of an object. */
  private heldBy(node: N): N {
    return this.names.unwrap(this.names.follow(node) ?? node);
  }

  /** The name `node` reads through a type-only import or export, `undefined` when it reads a value. */
  private typeOnlyName(node: N): string | undefined {
    if (this.syntax.is(node, 'Identifier')) return this.isTypeOnly(this.semantics.symbolAt(node)) ? this.syntax.textOf(node) : undefined;
    const member = this.names.member(node);
    if (member === undefined) return undefined;
    if (member.shorthand && this.isTypeOnly(member.shorthand)) return this.semantics.nameOf(member.shorthand);
    // A member of a namespace: the export that gives the member, or the namespace import, also held by a const.
    const holder = this.heldBy(member.object);
    const typeOnly = this.isTypeOnly(this.semantics.symbolAt(node))
      || this.typeOnlyName(member.object) !== undefined
      || (this.syntax.is(holder, 'Identifier') && (this.isTypeOnly(this.semantics.symbolAt(holder)) || this.isTypeOnlyMember(holder, member.name)));
    return typeOnly ? this.syntax.textOf(node) : undefined;
  }

  /** `ns.A` of `import * as ns`, where the module gives `A` as a type only: the checker finds no member there. */
  private isTypeOnlyMember(namespace: N, name: string): boolean {
    const symbol = this.semantics.symbolAt(namespace);
    if (!symbol || !this.semantics.symbolIs(symbol, 'alias')) return false;
    return this.exports.givesTypeOnlyMember(this.semantics.aliasedSymbol(symbol), name);
  }

  private isTypeOnly(symbol: SymbolRef | undefined): boolean {
    return symbol !== undefined && this.exports.givesTypeOnly(symbol);
  }
}
