import { defineBuilderConfig } from '@djodjonx/neosyringe';
import { store } from '../store/store.container';
import { loggerToken } from '../tokens';
import { BackofficeLogger } from './logger';
import { SalesReport } from './reports';
import { RestockPlanner } from './restock';

/** What the people of the shop see. Its logger hides the one of the application, in this container only. */
export const backoffice = defineBuilderConfig({
  name: 'Backoffice',
  useContainer: store,
  injections: [
    { token: loggerToken, provider: BackofficeLogger, scoped: true },
    { token: SalesReport },
    { token: RestockPlanner },
  ],
});
