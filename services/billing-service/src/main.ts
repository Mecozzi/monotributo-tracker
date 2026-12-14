import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configurarApp } from './bootstrap';

async function bootstrap() {
  const app = configurarApp(await NestFactory.create(AppModule));
  const puerto = Number(process.env.PORT ?? 3001);
  await app.listen(puerto);
  Logger.log(`billing-service escuchando en :${puerto} (docs en /docs)`, 'Bootstrap');
}
bootstrap();
