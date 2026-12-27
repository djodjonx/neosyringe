import { realm } from './fragments';

interface SingleAccessor {
  name: string;
  returns: string;
  tokenKey: string;
  /** The expression that builds the value, asserted to the accessor's type. */
  created: string;
  asType: string;
  mockType: string;
  transient: boolean;
  asyncSingleton: boolean;
  /** A sync class built in place (`inlined`): the value is an object, so one cache read tells a hit from a miss. */
  builtInPlace: boolean;
  honourOverrides: boolean;
  stored: string;
  /** A sync class of a slotted table: the read and the store in one expression, `(read) ?? $$(...)`. */
  fused?: string;
  formatToken: string;
}

/**
 * Registrations from which a sync class built in place is read and stored in one expression. A smaller container keeps the
 * block that reads line by line, the one docs/guide/how-it-works.md shows: a few lines have nothing to save.
 */
export const FUSED_FROM = 16;

/**
 * The `_get_` accessor of open mode: the read of `_direct_` and the resolve event in one method. An override answers
 * through `_mock` and fires the event, a cache hit fires it, a fresh value is stored then fires it.
 */
export function singleAccessor(a: SingleAccessor): string {
  const mock = a.honourOverrides
    ? `if (this.overrides.has(${a.tokenKey})) {
      const __neoMocked = this._mock${a.mockType}(${a.tokenKey});
      this.notifyResolve(${a.tokenKey}, __neoMocked);
      return __neoMocked;
    }
    `
    : '';
  // The one expression of a fused read is told to the listeners as it is returned: the accessor names its token once more, not twice.
  if (a.fused !== undefined && !a.transient && !a.asyncSingleton) {
    return `
  private ${a.name}(): ${a.returns} {
    ${mock}return this.notifyResolve(${a.tokenKey}, ${a.fused});
  }`;
  }
  const read = a.transient
    ? `const __neoValue: ${a.returns} = ${a.created};`
    : a.asyncSingleton
      ? `if (!this.instances.has(${a.tokenKey})) throw new ${realm('Error')}('async singleton is not prepared: ' + ${a.formatToken}(${a.tokenKey}));
    const __neoValue: ${a.returns} = this.instances.get(${a.tokenKey})${a.asType};`
      : a.builtInPlace
        ? `let __neoValue: ${a.returns} = this.instances.get(${a.tokenKey})${a.asType};
    if (__neoValue === undefined) {
      __neoValue = ${a.created};
      ${a.stored}
    }`
        : `let __neoValue: ${a.returns};
    if (this.instances.has(${a.tokenKey})) __neoValue = this.instances.get(${a.tokenKey})${a.asType};
    else {
      __neoValue = ${a.created};
      ${a.stored}
    }`;
  return `
  private ${a.name}(): ${a.returns} {
    ${mock}${read}
    this.notifyResolve(${a.tokenKey}, __neoValue);
    return __neoValue;
  }`;
}
