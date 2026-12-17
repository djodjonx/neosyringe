/**
 * The locals, parameters and catch bindings the generator writes inside the methods of a container. A name of the
 * user's file that equals one of them is captured by it wherever the generated text reads that name as a token key or a
 * class (`token === token`, `const instance = new instance()`).
 *
 * The list is the one of issue #277: the creators, the resolvers, the policy reads, the lifecycle and the many entries.
 * Every `__neo` name is one of them too: the prefix is the generator's own.
 */
const GENERATED_LOCALS: ReadonlySet<string> = new Set([
  'token', 'instance', 'result', 'target', 'key', 'host', 'all', 'options', 'apply', 'factory', 'entries', 'userFactory',
]);

/** True when the generator may declare `name` as a local of a generated body. */
export function isGeneratedLocal(name: string): boolean {
  return GENERATED_LOCALS.has(name) || name.startsWith('__neo');
}
