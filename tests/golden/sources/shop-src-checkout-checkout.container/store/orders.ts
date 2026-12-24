import type { Clock } from '../shared/clock';
import type { Database } from '../shared/database';

export interface Order {
  readonly id: string;
  readonly customer: string;
  readonly lines: ReadonlyArray<{ readonly product: string; readonly count: number }>;
  /** In cents, tax and shipping included. */
  readonly total: number;
  readonly date: Date;
}

export class OrderRepository {
  constructor(private readonly database: Database, private readonly clock: Clock) {}

  private get table(): Map<string, Order> {
    return this.database.table<Order>('orders');
  }

  add(order: Omit<Order, 'id' | 'date'>): Order {
    const saved = { ...order, id: `order-${this.table.size + 1}`, date: this.clock.now() };
    this.table.set(saved.id, saved);
    return saved;
  }

  all(): Order[] {
    return [...this.table.values()];
  }
}
