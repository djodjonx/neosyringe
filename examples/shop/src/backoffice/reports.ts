import type { Logger } from '../shared/logger';
import type { OrderRepository } from '../store/orders';
import type { PriceList } from '../store/prices';

export class SalesReport {
  constructor(private readonly orders: OrderRepository, private readonly prices: PriceList, private readonly logger: Logger) {}

  print(): void {
    const orders = this.orders.all();
    this.logger.info(`orders: ${orders.length}, ${this.prices.format(orders.reduce((sum, { total }) => sum + total, 0))}`);
  }
}
