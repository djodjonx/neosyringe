import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  await app.listen(process.env.PORT ?? 3000);
  console.log(`NeoSyringe + NestJS running on ${await app.getUrl()}`);
  console.log('Open it in your browser for the interactive UI');
}

await bootstrap();
