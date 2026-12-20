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
    const call = (...args: unknown[]): unknown => {
      before();
      try {
        return Reflect.apply(member, operations, args);
      } catch (error) {
        throw translate(error, owner === undefined ? String(name) : `${owner}.${String(name)}`);
      }
    };
    Object.defineProperty(wrapped, name, { value: call, enumerable: true });
  }
  return wrapped;
}
