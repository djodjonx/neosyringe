/** The Deno or Node of the suite, read from the environment. */
export interface DirectRuntime {
  readonly name: 'deno' | 'node';
  readonly path: string;
  readonly version: string;
}

export function findRuntime(env: Readonly<Record<string, string | undefined>> = process.env): DirectRuntime {
  return {
    name: env.NEOSYRINGE_RUNTIME === 'deno' ? 'deno' : 'node',
    path: env.NEOSYRINGE_RUNTIME_BIN ?? process.execPath,
    version: env.NEOSYRINGE_EXPECT_RUNTIME ?? process.versions.node,
  };
}
