// The install plan of a framework example (examples/nestjs, examples/nuxt): which specifier each @djodjonx/* package gets.

export interface ExamplePlan {
  /** The package.json to install: the example's own, with every @djodjonx/* entry pointing at an archive. */
  packageJson: Record<string, unknown>;
  /** The npm `overrides` the plan wrote: every archive, so core and ui follow too. */
  overrides: Record<string, string>;
}

/**
 * Plans the install of an example on the archives of a commit. `archives` maps each packed package name to its .tgz.
 * Stub of the red commit: it plans nothing.
 */
export function planExample(pkg: Record<string, unknown>, _archives: Readonly<Record<string, string>>): ExamplePlan {
  return { packageJson: pkg, overrides: {} };
}
