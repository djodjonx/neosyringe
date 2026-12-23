/**
 * The same object, every function member wrapped: `before` runs first, and `translate` maps what the call throws.
 * One wrapper for every operation, so no operation can forget the closed check. `translate` also gets the name of the operation,
 * `<owner>.<name>` as the port lists them, when the caller gives the `owner`.
 */
export function guarded<T extends object>(
  operations: T,
  before: () => void,
  translate: (error: unknown, operation: string) => unknown,
  owner?: string,
): T {
  const wrapped: T = { ...operations };
  for (const name of Object.keys(wrapped) as (keyof T)[]) {
    const member: unknown = wrapped[name];
    if (typeof member !== 'function') continue;
    // An operation of the port takes two arguments at most: a rest array and `Reflect.apply` cost on each read of the analysis.
    const operation = member as (first?: unknown, second?: unknown, third?: unknown) => unknown;
    const call = (first?: unknown, second?: unknown, third?: unknown): unknown => {
      before();
      try {
        return operation.call(operations, first, second, third);
      } catch (error) {
        throw translate(error, owner === undefined ? String(name) : `${owner}.${String(name)}`);
      }
    };
    Object.defineProperty(wrapped, name, { value: call, enumerable: true });
  }
  return wrapped;
}
