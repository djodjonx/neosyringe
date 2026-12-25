import { Module } from '@nestjs/common';
import { CatsModule } from './http/cats.module.js';
import { AppController } from './http/app.controller.js';

@Module({
  imports: [CatsModule],
  controllers: [AppController],
})
export class AppModule {}
