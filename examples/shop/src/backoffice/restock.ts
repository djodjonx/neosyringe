import type { Logger } from '../shared/logger';
import type { ProductRepository } from '../store/products';
import type { StockService } from '../store/stock';

const LOW = 4;

export class RestockPlanner {
  constructor(private readonly products: ProductRepository, private readonly stock: StockService, private readonly logger: Logger) {}

  print(): void {
    const low = this.products.all().filter(({ id }) => this.stock.left(id) < LOW);
    this.logger.info(`to order again: ${low.map(({ name }) => name).join(', ')}`);
  }
}
