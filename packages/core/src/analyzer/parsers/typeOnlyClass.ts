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

/** Objects entered one inside the other before the read stops. */
const MAX_OBJECT_DEPTH = 20;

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
    const links = this.names.links(written);
    if (this.names.namesNoClass(links[links.length - 1]!)) return undefined;
    const name = this.typeOnlyLink(links, 0);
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

  /** The name of the link nearest to the class that reads through a type-only import or export. */
  private typeOnlyLink(links: readonly N[], depth: number): string | undefined {
    for (let at = links.length - 1; at >= 0; at--) {
      const name = this.typeOnlyName(links[at]!, depth);
      if (name !== undefined) return name;
    }
    return undefined;
  }

  /**
   * The name `node` reads through a type-only import or export, `undefined` when it reads a value. `depth` counts the
   * objects already entered: an object may lead back to the member that reads it.
   */
  private typeOnlyName(node: N, depth: number): string | undefined {
    if (this.syntax.is(node, 'Identifier')) return this.isTypeOnly(this.semantics.symbolAt(node)) ? this.syntax.textOf(node) : undefined;
    const member = depth < MAX_OBJECT_DEPTH ? this.names.member(node) : undefined;
    if (member === undefined) return undefined;
    if (member.shorthand && this.isTypeOnly(member.shorthand)) return this.semantics.nameOf(member.shorthand);
    // The export that gives a member of a namespace, then every link of the object, the namespace import included.
    const objects = this.names.links(member.object);
    const typeOnly = this.isTypeOnly(this.semantics.symbolAt(node))
      || this.typeOnlyLink(objects, depth + 1) !== undefined
      || objects.some((object) => this.syntax.is(object, 'Identifier') && this.isTypeOnlyMember(object, member.name));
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
