import { defineBuilderConfig } from '@djodjonx/neosyringe';
import { store } from '../store/store.container';
import { orderListenerToken } from '../tokens';
import { Cart } from './cart';
import { Checkout } from './checkout';
import { LoyaltyPoints, OrderEvents, ReceiptSender } from './listeners';
import { PaymentGateway } from './payment';
import { ShippingCalculator } from './shipping';
import { TaxCalculator } from './tax';

/** One order, from the cart to the receipt. */
export const checkout = defineBuilderConfig({
  name: 'Checkout',
  useContainer: store,
  injections: [
    { token: Cart },
    { token: TaxCalculator },
    { token: ShippingCalculator },
    { token: PaymentGateway },
    { token: orderListenerToken, provider: ReceiptSender, multi: true },
    { token: orderListenerToken, provider: LoyaltyPoints, multi: true },
    {
      token: OrderEvents,
      useFactory: true,
      dependencies: [{ all: orderListenerToken }],
      provider: (context) => new OrderEvents(context.resolveAll(orderListenerToken)),
    },
    { token: Checkout },
  ],
});
