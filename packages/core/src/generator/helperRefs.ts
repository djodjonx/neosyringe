import type { HelperId } from './fragments';

// The shapes a container text and its emitters share with the registry of the module helpers. This file imports no emitter: the
// emitters and the registry (`moduleHelpers.ts`) both read it, so neither has to import the other for a type or a name.

/** The helpers a registry can hold. The three `factory*` ids are the ones of the catalog of `factoryLeaseHelpers`. */
export type SharedHelperId = 'controller' | 'formatToken' | 'asyncDisposalBase' | Extract<HelperId, 'factoryPolicy' | 'factoryLease' | 'factoryContext'>;

/**
 * What the text of a container calls: the expression that names each helper. Inline, a member of the class; shared, a name
 * of the module.
 */
export interface HelperRefs {
  readonly controller: string;
  readonly lease: string;
  /** The class a factory context is made with: `new ${contextClass}(...)`. */
  readonly contextClass: string;
  readonly policyOf: string;
  /** The type of a policy, as the fields of a declaration name it. */
  readonly policyType: string;
  readonly formatToken: string;
  /**
   * What follows the `read` argument of a lease call: nothing for the lease of the class, which reads the signal of its host
   * itself; for the lease of the module, the member `this._neoSignal`, written where the private member is reachable. It is
   * the method, not a function that calls it: a call makes no closure.
   */
  readonly leaseSignal: string;
}

/** The refs of a class that carries its helpers. */
export function inlineRefs(className: string): HelperRefs {
  return {
    controller: `${className}.__neoController`,
    lease: `${className}.__neoLease`,
    contextClass: `${className}.__neoContext`,
    policyOf: `${className}.__neoPolicyOf`,
    policyType: `ReturnType<typeof ${className}.__neoPolicyOf>`,
    formatToken: `${className}.formatToken`,
    leaseSignal: '',
  };
}

/**
 * What an emitter asks of the registry of the module helpers: the names it writes, and the claims it makes. `ModuleHelpers` is
 * the one registry; an emitter reads this shape so it does not import the file that imports the emitters.
 */
export interface SharedHelpers {
  refs(): HelperRefs;
  claim(id: SharedHelperId): void;
  claimLife(): string;
  asyncDisposalBaseName(): string;
}
