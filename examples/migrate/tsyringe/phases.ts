import 'reflect-metadata';
import { container as legacyContainer } from 'tsyringe';
import { declareContainerTokens, defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';

// #region services
class ServiceA {
  readonly origin = 'ServiceA';
}
class ServiceB {
  readonly origin = 'ServiceB';
}

legacyContainer.registerSingleton(ServiceA);
legacyContainer.registerSingleton(ServiceB);

interface BPort {
  readonly origin: string;
}

class NewServiceD {
  constructor(readonly b: BPort) {}
}
// #endregion services

// #region phase-1
// Phase 1: bridge everything. Nothing moves yet.
const everything = declareContainerTokens<{
  ServiceA: ServiceA;
  ServiceB: ServiceB;
}>(legacyContainer);

export const phase1 = defineBuilderConfig({
  name: 'Phase1',
  useContainer: everything,
  injections: [],
});
// #endregion phase-1

// #region phase-2
// Phase 2: a new service lives in NeoSyringe and reads ServiceB through a factory.
const legacyForD = declareContainerTokens<{
  ServiceA: ServiceA;
  ServiceB: ServiceB;
}>(legacyContainer);

export const phase2 = defineBuilderConfig({
  name: 'Phase2',
  useContainer: legacyForD,
  injections: [
    {
      token: useInterface<BPort>(),
      useFactory: true,
      dependencies: [],
      provider: () => legacyContainer.resolve(ServiceB),
    },
    { token: NewServiceD },
  ],
});
// #endregion phase-2

// #region phase-3
// Phase 3: move ServiceA. Drop it from the declaration, register it here.
const remaining = declareContainerTokens<{
  ServiceB: ServiceB;
}>(legacyContainer);

export const phase3 = defineBuilderConfig({
  name: 'Phase3',
  useContainer: remaining,
  injections: [
    { token: ServiceA },
    {
      token: useInterface<BPort>(),
      useFactory: true,
      dependencies: [],
      provider: () => legacyContainer.resolve(ServiceB),
    },
    { token: NewServiceD },
  ],
});
// #endregion phase-3

// #region phase-4
// Phase 4: ServiceB moved too. No bridge left.
export const phase4 = defineBuilderConfig({
  name: 'Phase4',
  injections: [
    { token: ServiceA },
    { token: useInterface<BPort>(), provider: ServiceB },
    { token: NewServiceD },
  ],
});
// #endregion phase-4

export function run() {
  return {
    phase1: phase1.resolve(ServiceA) === legacyContainer.resolve(ServiceA),
    phase2: phase2.resolve(NewServiceD).b === legacyContainer.resolve(ServiceB),
    phase3Moved: phase3.resolve(ServiceA) !== legacyContainer.resolve(ServiceA),
    phase3Legacy: phase3.resolve(NewServiceD).b === legacyContainer.resolve(ServiceB),
    phase4: phase4.resolve(NewServiceD).b.origin,
  };
}
