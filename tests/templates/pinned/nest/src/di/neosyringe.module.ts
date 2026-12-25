import { Module } from '@nestjs/common';
import { container } from './container.js';
import { CatsService } from '../domain/cats.service.js';

@Module({
  providers: [
    {
      provide: CatsService,
      useValue: container.resolve(CatsService),
    },
  ],
  exports: [CatsService],
})
export class NeoSyringeModule {}
