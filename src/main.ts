import 'reflect-metadata';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ConfigService } from '@nestjs/config';
import helmet from 'helmet';
import { AppModule } from './app.module';

export function configureApp(app: INestApplication, config: ConfigService) {
  app.setGlobalPrefix('api/v1');
  if ('useBodyParser' in app && typeof (app as NestExpressApplication).useBodyParser === 'function') {
    (app as NestExpressApplication).useBodyParser('json', { limit: '16mb' });
  }
  app.use(helmet());
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }),
  );

  const nodeEnv = (config.get<string>('NODE_ENV') ?? 'development').toLowerCase();
  const rawOrigins = (config.get<string>('CORS_ORIGINS') ?? '').trim();
  const allowList = rawOrigins
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (nodeEnv === 'production' && (allowList.length === 0 || allowList.includes('*'))) {
    throw new Error('CORS_ORIGINS must specify explicit allowed origins in production (never *).');
  }

  app.enableCors({
    origin: allowList.length > 0 ? allowList : ['http://localhost:3001', 'http://localhost:5173'],
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key', 'X-Razorpay-Signature', 'X-Hub-Signature-256'],
  });
}

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true });
  const config = app.get(ConfigService);
  configureApp(app, config);

  const port = Number(config.get<number>('PORT', 3000));
  await app.listen(port);
}

if (require.main === module) {
  bootstrap();
}
