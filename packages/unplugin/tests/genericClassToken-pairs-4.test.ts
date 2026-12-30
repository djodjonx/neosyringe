import { afterEach } from 'vitest';
import { workspace } from './helpers/check-and-run';
import { describePairs } from './helpers/generic-class-token';

/** Part 4 of 4 of the pairs of registrations of one generic class token: see `helpers/generic-class-token.ts`. */

afterEach(() => workspace.release());

describePairs(4);
