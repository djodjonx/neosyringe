// #region route
import { useInterface } from '@djodjonx/neosyringe';
import { serverContainer, type IClock } from '../di/container';

export default defineEventHandler(() => ({
  now: serverContainer.resolve(useInterface<IClock>()).now(),
}));
// #endregion route
