import { defineBuilderConfig } from '@djodjonx/neosyringe';

export class Clock {
  now(): number {
    return 1;
  }
}

// The build replaces this call with the generated container: every line below it moves in the overlay.
export const container = defineBuilderConfig({
  name: 'SourceMapContainer',
  injections: [{ token: Clock }],
});

export function explodeAfterEdit(): never {
  throw new Error('container boom');
}
