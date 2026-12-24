import type { Logger } from '../shared/logger';
import type { PriceList } from '../store/prices';

export class PaymentGateway {
  constructor(private readonly prices: PriceList, private readonly logger: Logger) {}

  charge(customer: string, cents: number): void {
    this.logger.info(`${customer} pays ${this.prices.format(cents)}`);
  }
}
