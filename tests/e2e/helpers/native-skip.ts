/**
 * The one way a test of tests/e2e skips itself on the 7.1.2 run, besides the three that do not depend on the compiler
 * (`GOLDEN_CHILD`, win32, a missing dist file). The job `TypeScript 7.1` sets `NEOSYRINGE_EXPECT_BINDING=typescript-native`;
 * that is how this detects the native run. The reason is printed, so it shows in the report of the run:
 *
 *     it.skipIf(skipOnNative('the tsc transformer is refused on 7.1'))('name', () => { ... });
 */
export function skipOnNative(reason: string): boolean {
  if (reason.trim() === '') throw new Error('skipOnNative needs a reason: say why this test cannot run on TypeScript 7.1.');
  if (process.env.NEOSYRINGE_EXPECT_BINDING !== 'typescript-native') return false;
  console.info(`skipped on typescript-native: ${reason}`);
  return true;
}
