/** Tables in memory: the example needs no server. */
export class Database {
  private readonly tables = new Map<string, Map<string, unknown>>();

  /** What a real driver does here takes time: the container builds this service in `initialize()`. */
  static async connect(): Promise<Database> {
    await Promise.resolve();
    return new Database();
  }

  table<Row>(name: string): Map<string, Row> {
    const table = this.tables.get(name) ?? new Map<string, unknown>();
    this.tables.set(name, table);
    return table as Map<string, Row>;
  }
}
