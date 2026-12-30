import { defineBuilderConfig, definePartialConfig, useInterface } from '@djodjonx/neosyringe';

interface Logger {
  id: string;
}
class Console implements Logger {
  id = 'console';
}
class Mail {
  subject = 'mail';
}

const logger = useInterface<Logger>();

// A partial lists a partial in `extends`; a container extends the outer one.
const inner = definePartialConfig({ injections: [{ token: logger, provider: Console }] });
const outer = definePartialConfig({ extends: [inner], injections: [{ token: Mail }] });

export const nested = defineBuilderConfig({ extends: [outer], injections: [] });
export const fromInner: Logger = nested.resolve(logger);
