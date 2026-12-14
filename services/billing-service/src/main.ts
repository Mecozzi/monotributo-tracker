// La instrumentación tiene que cargarse antes que cualquier otro módulo.
import { iniciarTracing } from './observabilidad/tracing';
iniciarTracing('billing-service');

import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { configurarApp } from './bootstrap';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  app.useLogger(app.get(Logger));
  configurarApp(app);
  const puerto = Number(process.env.PORT ?? 3001);
  await app.listen(puerto);
  app.get(Logger).log(`billing-service escuchando en :${puerto} (docs en /docs, métricas en /metrics)`);
}
bootstrap();
