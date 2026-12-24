import { Module } from '@nestjs/common';
import { CatsController } from './cats.controller.js';
import { NeoSyringeModule } from '../di/neosyringe.module.js';

@Module({
  imports: [NeoSyringeModule],
  controllers: [CatsController],
})
export class CatsModule {}
