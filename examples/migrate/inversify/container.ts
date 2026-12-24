import 'reflect-metadata';
import { Container, injectable } from 'inversify';
import { declareContainerTokens, defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';

// #region legacy
// Your existing InversifyJS setup stays as it is.
@injectable()
class DatabaseConnection {
  query(sql: string): string[] {
    return [`rows for ${sql}`];
  }
}

const inversifyContainer = new Container();
inversifyContainer.bind(DatabaseConnection).toSelf().inSingletonScope();
// #endregion legacy

// #region declare
// NeoSyringe calls resolve(token) and InversifyJS reads with get(token): wrap it once.
const legacy = declareContainerTokens<{
  DatabaseConnection: DatabaseConnection;
}>({ resolve: (token: new () => unknown) => inversifyContainer.get(token) });
// #endregion declare

// #region bridge
interface Database {
  query(sql: string): string[];
}

class HealthService {
  constructor(readonly connection: DatabaseConnection) {} // a declared class: the InversifyJS instance itself
}

class ReportService {
  constructor(private db: Database) {} // an interface: the factory below reads it from InversifyJS

  render(table: string): string {
    return this.db.query(`select * from ${table}`).join(', ');
  }
}

export const container = defineBuilderConfig({
  name: 'ReportingApp',
  useContainer: legacy,
  injections: [
    {
      token: useInterface<Database>(),
      useFactory: true,
      dependencies: [],
      provider: () => inversifyContainer.get(DatabaseConnection),
    },
    { token: ReportService },
    { token: HealthService },
  ],
});
// #endregion bridge

// #region run
const connection = container.resolve(DatabaseConnection); // the InversifyJS instance
connection.query('orders'); // ['rows for orders']

container.resolve(ReportService).render('orders'); // 'rows for select * from orders'
// #endregion run

export function run() {
  return {
    sameInstance: container.resolve(DatabaseConnection) === inversifyContainer.get(DatabaseConnection),
    sameInService: container.resolve(HealthService).connection === inversifyContainer.get(DatabaseConnection),
    rows: container.resolve(DatabaseConnection).query('orders'),
    report: container.resolve(ReportService).render('orders'),
  };
}
