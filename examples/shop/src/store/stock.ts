import type { Database } from '../shared/database';
import type { ProductRepository } from './products';

const FIRST_STOCK = 5;

export class StockService {
  constructor(private readonly database: Database, products: ProductRepository) {
    for (const { id } of products.all()) this.table.set(id, FIRST_STOCK);
  }

  private get table(): Map<string, number> {
    return this.database.table<number>('stock');
  }

  left(id: string): number {
    return this.table.get(id) ?? 0;
  }

  take(id: string, count: number): void {
    const left = this.left(id) - count;
    if (left < 0) throw new Error(`Not enough ${id} in stock`);
    this.table.set(id, left);
  }
}
