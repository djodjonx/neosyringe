import type { PriceList } from './prices';
import type { ProductRepository } from './products';
import type { StockService } from './stock';

export class CatalogSearch {
  constructor(private readonly products: ProductRepository, private readonly prices: PriceList, private readonly stock: StockService) {}

  find(text: string): string[] {
    return this.products.all()
      .filter(({ id, name }) => name.toLowerCase().includes(text.toLowerCase()) && this.stock.left(id) > 0)
      .map(({ name, price }) => `${name}, ${this.prices.format(price)}`);
  }
}
