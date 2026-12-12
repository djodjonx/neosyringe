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

class ReportService {
  constructor(private db: Database) {} // an InversifyJS instance, given by the factory below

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
    rows: container.resolve(DatabaseConnection).query('orders'),
    report: container.resolve(ReportService).render('orders'),
  };
}
