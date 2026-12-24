import type { Logger } from '../shared/logger';
import type { Mailer } from '../shared/mailer';
import type { Order } from '../store/orders';

/** What happens after an order. `OrderEvents` calls all of them. */
export interface OrderListener {
  ordered(order: Order): void;
}

export class ReceiptSender implements OrderListener {
  constructor(private readonly mailer: Mailer) {}

  ordered(order: Order): void {
    this.mailer.send(order.customer, `receipt of ${order.id}`);
  }
}

export class LoyaltyPoints implements OrderListener {
  constructor(private readonly logger: Logger) {}

  ordered(order: Order): void {
    this.logger.info(`${order.customer} wins ${Math.floor(order.total / 100)} points`);
  }
}

export class OrderEvents {
  constructor(private readonly listeners: readonly OrderListener[]) {}

  ordered(order: Order): void {
    for (const listener of this.listeners) listener.ordered(order);
  }
}
