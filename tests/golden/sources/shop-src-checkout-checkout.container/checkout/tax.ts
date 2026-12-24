import type { Config } from '../shared/config';

export class TaxCalculator {
  constructor(private readonly config: Config) {}

  taxOn(cents: number): number {
    return Math.round((cents * this.config.taxRate) / 100);
  }
}
