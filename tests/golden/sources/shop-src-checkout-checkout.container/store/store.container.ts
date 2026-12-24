import { defineBuilderConfig } from '@djodjonx/neosyringe';
import { app } from '../app.container';
import { OrderRepository } from './orders';
import { PriceList } from './prices';
import { ProductRepository } from './products';
import { CatalogSearch } from './search';
import { StockService } from './stock';

/** What the shop sells and what it sold. */
export const store = defineBuilderConfig({
  name: 'Store',
  useContainer: app,
  injections: [
    { token: ProductRepository },
    { token: PriceList },
    { token: StockService },
    { token: OrderRepository },
    { token: CatalogSearch },
  ],
});
