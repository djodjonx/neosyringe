import { expect } from 'vitest';
import { loadPort } from './open';

/** The error a compiler process failure throws, from the port under test. */
export async function loadProcessError(): Promise<new (...args: never[]) => Error> {
  const port = await loadPort();
  const found = port['CompilerProcessError'];
  expect(typeof found, 'the port exports CompilerProcessError').toBe('function');
  return found as new (...args: never[]) => Error;
}
