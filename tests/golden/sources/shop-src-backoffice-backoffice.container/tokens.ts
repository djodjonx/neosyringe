import { useInterface } from '@djodjonx/neosyringe';
import type { OrderListener } from './checkout/listeners';
import type { Config } from './shared/config';
import type { Logger } from './shared/logger';

export const configToken = useInterface<Config>();
export const loggerToken = useInterface<Logger>();
export const orderListenerToken = useInterface<OrderListener>();
