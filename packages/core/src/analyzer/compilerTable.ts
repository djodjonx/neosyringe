import type { DependencyGraph, ScopeInput, ServiceDefinition } from '../model/graph';
import type { SymbolRef } from '../compiler';
import type { CompilerNode } from './shared/plainFacts';

/**
 * What the analysis keeps of a registration beside the plain graph: the nodes and the symbols of the compiler. The graph
 * model holds none of them, so the generator reads plain data only. Each answer is keyed by the object the analysis made
 * (a service, a scope input, a graph): two analyses never share a key, and nothing sits at module scope.
 */
export interface CompilerTable {
  /** The node where the registration was written. */
  registrationNode(service: ServiceDefinition): CompilerNode | undefined;
  /** The symbol of the class a registration provides. Absent for a factory and a value. */
  implementationSymbol(service: ServiceDefinition): SymbolRef | undefined;
  /** The symbol of the token, when it is a class or a value. */
  tokenSymbol(service: ServiceDefinition): SymbolRef | undefined;
  /** The node of a scope input in the list `scopeInputs` declares. */
  scopeInputNode(input: ScopeInput): CompilerNode | undefined;
  /** The symbol of the class a parent token names, for the child graph. */
  parentClassTokenSymbol(graph: DependencyGraph<unknown>, tokenId: string): SymbolRef | undefined;
}

/** What the analysis writes: the same reads, and the way a fact is recorded. */
export interface CompilerTableWriter extends CompilerTable {
  record(service: ServiceDefinition, facts: { registrationNode?: CompilerNode; implementationSymbol?: SymbolRef; tokenSymbol?: SymbolRef }): void;
  /** `to` holds the facts of `from` (the analysis copies a service, never mutates the collected one). */
  copy(from: ServiceDefinition, to: ServiceDefinition): void;
  recordScopeInput(input: ScopeInput, node: CompilerNode): void;
  recordParentClassToken(graph: DependencyGraph<unknown>, tokenId: string, symbol: SymbolRef): void;
  /** `to` holds the parent class tokens of `from`. */
  copyParentClassTokens(from: DependencyGraph<unknown>, to: DependencyGraph<unknown>): void;
}

interface ServiceFacts {
  registrationNode?: CompilerNode;
  implementationSymbol?: SymbolRef;
  tokenSymbol?: SymbolRef;
}

class Table implements CompilerTableWriter {
  private readonly services = new WeakMap<ServiceDefinition, ServiceFacts>();
  private readonly inputs = new WeakMap<ScopeInput, CompilerNode>();
  private readonly parents = new WeakMap<DependencyGraph<unknown>, Map<string, SymbolRef>>();

  registrationNode(service: ServiceDefinition): CompilerNode | undefined {
    return this.services.get(service)?.registrationNode;
  }

  implementationSymbol(service: ServiceDefinition): SymbolRef | undefined {
    return this.services.get(service)?.implementationSymbol;
  }

  tokenSymbol(service: ServiceDefinition): SymbolRef | undefined {
    return this.services.get(service)?.tokenSymbol;
  }

  scopeInputNode(input: ScopeInput): CompilerNode | undefined {
    return this.inputs.get(input);
  }

  parentClassTokenSymbol(graph: DependencyGraph<unknown>, tokenId: string): SymbolRef | undefined {
    return this.parents.get(graph)?.get(tokenId);
  }

  record(service: ServiceDefinition, facts: ServiceFacts): void {
    this.services.set(service, { ...this.services.get(service), ...facts });
  }

  copy(from: ServiceDefinition, to: ServiceDefinition): void {
    const facts = this.services.get(from);
    if (facts) this.services.set(to, { ...facts });
  }

  recordScopeInput(input: ScopeInput, node: CompilerNode): void {
    this.inputs.set(input, node);
  }

  recordParentClassToken(graph: DependencyGraph<unknown>, tokenId: string, symbol: SymbolRef): void {
    let symbols = this.parents.get(graph);
    if (!symbols) {
      symbols = new Map();
      this.parents.set(graph, symbols);
    }
    symbols.set(tokenId, symbol);
  }

  copyParentClassTokens(from: DependencyGraph<unknown>, to: DependencyGraph<unknown>): void {
    const symbols = this.parents.get(from);
    if (!symbols) return;
    for (const [tokenId, symbol] of symbols) this.recordParentClassToken(to, tokenId, symbol);
  }
}

/** A table of its own, for one analysis. */
export function createCompilerTable(): CompilerTableWriter {
  return new Table();
}

