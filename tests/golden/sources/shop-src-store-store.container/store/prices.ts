import type { Config } from '../shared/config';
import type { ProductRepository } from './products';

export class PriceList {
  constructor(private readonly products: ProductRepository, private readonly config: Config) {}

  priceOf(id: string): number {
    return this.products.get(id).price;
  }

  format(cents: number): string {
    return `${(cents / 100).toFixed(2)} ${this.config.currency}`;
  }
}
