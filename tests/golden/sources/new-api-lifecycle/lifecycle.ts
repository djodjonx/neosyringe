import { defineBuilderConfig } from '@djodjonx/neosyringe';

// #region container
class Logger {
  readonly kind = 'logger';
}

class RequestContext {
  readonly kind = 'context';
}

export const container = defineBuilderConfig({
  name: 'LifecycleApp',
  injections: [
    { token: Logger }, // singleton: the default
    { token: RequestContext, lifecycle: 'transient' },
  ],
});
// #endregion container

export function run() {
  // #region resolve
  const sameLogger = container.resolve(Logger) === container.resolve(Logger);
  const sameContext = container.resolve(RequestContext) === container.resolve(RequestContext);
  // #endregion resolve
  return `logger shared: ${sameLogger}; context shared: ${sameContext}`;
}
