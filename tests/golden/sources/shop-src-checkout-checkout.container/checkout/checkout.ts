import type { Order, OrderRepository } from '../store/orders';
import type { StockService } from '../store/stock';
import type { Cart } from './cart';
import type { OrderEvents } from './listeners';
import type { PaymentGateway } from './payment';
import type { ShippingCalculator } from './shipping';
import type { TaxCalculator } from './tax';

export class Checkout {
  constructor(
    private readonly cart: Cart,
    private readonly tax: TaxCalculator,
    private readonly shipping: ShippingCalculator,
    private readonly payment: PaymentGateway,
    private readonly stock: StockService,
    private readonly orders: OrderRepository,
    private readonly events: OrderEvents,
  ) {}

  order(customer: string): Order {
    const { lines, total } = this.cart;
    for (const { product, count } of lines) this.stock.take(product, count);
    const due = total + this.tax.taxOn(total) + this.shipping.priceFor(total);
    this.payment.charge(customer, due);
    const order = this.orders.add({ customer, lines, total: due });
    this.events.ordered(order);
    return order;
  }
}
