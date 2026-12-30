import { defineBuilderConfig, definePartialConfig } from '@djodjonx/neosyringe';

class Mail {
  subject = 'mail';
}
const inner = definePartialConfig({ injections: [{ token: Mail }] });
const parent = defineBuilderConfig({ injections: [] });

// An element of `extends` must be a partial: the error is on the element.
export const wrongElement = definePartialConfig({ extends: [inner, 3] });

// `useContainer` stays a member of a builder.
export const withParent = definePartialConfig({ extends: [inner], useContainer: parent });
