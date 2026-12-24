import type { PriceList } from '../store/prices';

export class Cart {
  private readonly counts = new Map<string, number>();

  constructor(private readonly prices: PriceList) {}

  add(product: string, count = 1): this {
    this.counts.set(product, (this.counts.get(product) ?? 0) + count);
    return this;
  }

  get lines(): Array<{ product: string; count: number }> {
    return [...this.counts].map(([product, count]) => ({ product, count }));
  }

  get total(): number {
    return this.lines.reduce((sum, { product, count }) => sum + this.prices.priceOf(product) * count, 0);
  }
}
