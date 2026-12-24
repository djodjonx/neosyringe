import type { Database } from '../shared/database';

export interface Product {
  readonly id: string;
  readonly name: string;
  /** In cents, without tax. */
  readonly price: number;
}

const PRODUCTS: readonly Product[] = [
  { id: 'mug', name: 'Coffee mug', price: 900 },
  { id: 'beans', name: 'Coffee beans', price: 1200 },
  { id: 'grinder', name: 'Hand grinder', price: 4500 },
];

export class ProductRepository {
  constructor(private readonly database: Database) {
    for (const product of PRODUCTS) this.table.set(product.id, product);
  }

  private get table(): Map<string, Product> {
    return this.database.table<Product>('products');
  }

  all(): Product[] {
    return [...this.table.values()];
  }

  get(id: string): Product {
    const product = this.table.get(id);
    if (product === undefined) throw new Error(`No product ${id}`);
    return product;
  }
}
