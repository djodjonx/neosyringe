import { backoffice } from './backoffice/backoffice.container';
import { RestockPlanner } from './backoffice/restock';
import { SalesReport } from './backoffice/reports';
import { Cart } from './checkout/cart';
import { Checkout } from './checkout/checkout';
import { checkout } from './checkout/checkout.container';
import { CatalogSearch } from './store/search';
import { store } from './store/store.container';

// Each container starts its parents first: the database is ready for both.
await checkout.initialize();
await backoffice.initialize();

for (const line of store.resolve(CatalogSearch).find('coffee')) console.log(line);

checkout.resolve(Cart).add('mug', 2).add('beans');
const order = checkout.resolve(Checkout).order('ada@example.com');
console.log(`${order.id} is on its way`);

backoffice.resolve(SalesReport).print();
backoffice.resolve(RestockPlanner).print();
