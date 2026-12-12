import { archiveSpec } from './workspace-install';

// The install plan of a framework example (examples/nestjs, examples/nuxt): which specifier each @djodjonx/* package gets.

export interface ExamplePlan {
  /** The package.json to install: the example's own, with every @djodjonx/* entry pointing at an archive. */
  packageJson: Record<string, unknown>;
  /** The npm `overrides` the plan wrote: every archive, so the packages the example does not declare (core, ui) follow too. */
  overrides: Record<string, string>;
}

const SCOPE = '@djodjonx/';
const DECLARED = ['dependencies', 'devDependencies'] as const;

function entries(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value));
}

/**
 * Plans the install of an example on the archives of a commit. `archives` maps each packed package name to its .tgz.
 * Every @djodjonx/* dependency and devDependency becomes `file:<archive>`, whatever its pin (older, equal or newer than the
 * workspace version), and `overrides` holds every archive, whether the example declares it or not. Throws when the example
 * declares no @djodjonx/* package, or one that has no archive; the input is not changed.
 */
export function planExample(pkg: Record<string, unknown>, archives: Readonly<Record<string, string>>): ExamplePlan {
  const declared = DECLARED.flatMap((field) => Object.keys(entries(pkg[field]))).filter((name) => name.startsWith(SCOPE));
  const label = typeof pkg.name === 'string' ? pkg.name : 'the example';
  if (declared.length === 0) throw new Error(`${label} has no @djodjonx/* dependency: nothing to install from an archive`);
  const specs: Record<string, string> = {};
  for (const [name, file] of Object.entries(archives)) specs[name] = archiveSpec(file);
  for (const name of declared) {
    if (!(name in specs)) throw new Error(`no archive for ${name}: ${label} cannot install it from this commit`);
  }
  const packageJson: Record<string, unknown> = { ...pkg };
  for (const field of DECLARED) {
    if (pkg[field] === undefined) continue;
    packageJson[field] = Object.fromEntries(Object.entries(entries(pkg[field])).map(([name, spec]) => [name, name.startsWith(SCOPE) ? specs[name] : spec]));
  }
  // Pins an override already holds are replaced; the other overrides stay.
  const overrides = { ...entries(pkg.overrides), ...specs };
  packageJson.overrides = overrides;
  return { packageJson, overrides: specs };
}
