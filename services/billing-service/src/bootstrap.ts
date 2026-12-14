import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';

/** Configuración común de la app (se reutiliza en main.ts y en los tests de integración). */
export function configurarApp(app: INestApplication) {
  app.use(helmet());
  // CORS solo para los orígenes configurados (el dashboard), no para cualquiera.
  app.enableCors({ origin: app.get(ConfigService).get<string[]>('corsOrigenes'), exposedHeaders: ['x-request-id', 'Idempotent-Replayed'] });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.enableShutdownHooks(); // cierra conexiones y frena el relay del outbox ordenadamente (SIGTERM)

  const doc = new DocumentBuilder()
    .setTitle('billing-service')
    .setDescription('Clientes monotributistas y emisión de facturas C')
    .setVersion('2.0')
    .build();
  SwaggerModule.setup('docs', app, SwaggerModule.createDocument(app, doc));
  return app;
}
