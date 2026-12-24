export interface Config {
  readonly shopName: string;
  readonly currency: string;
  /** In percent. */
  readonly taxRate: number;
}

export const config: Config = { shopName: 'Corner Shop', currency: 'EUR', taxRate: 20 };
