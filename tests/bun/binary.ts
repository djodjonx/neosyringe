/** The Bun binary of the suite. */
export interface Bun {
  readonly path: string;
  readonly version: string;
}

export function findBun(env: Readonly<Record<string, string | undefined>> = process.env): Bun {
  return { path: env.NEOSYRINGE_BUN ?? 'bun', version: '' };
}
