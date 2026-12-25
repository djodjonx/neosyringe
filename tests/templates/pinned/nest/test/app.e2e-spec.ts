import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';

describe('Cats API (e2e)', () => {
  let app: INestApplication;
  let cats: string;

  beforeAll(async () => {
    app = await NestFactory.create(AppModule, { logger: false });
    await app.listen(0);
    cats = `${await app.getUrl()}/cats`;
  });

  afterAll(async () => {
    await app.close();
  });

  it('stores a cat and lists it', async () => {
    const created = await fetch(cats, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Milo', age: 2, breed: 'Tabby' }),
    });
    expect(created.status).toBe(201);

    const listed: unknown = await (await fetch(cats)).json();
    expect(listed).toEqual([expect.objectContaining({ name: 'Milo', age: 2, breed: 'Tabby' })]);
  });
});
