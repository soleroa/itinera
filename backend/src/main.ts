import 'dotenv/config';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { configureApp, missingConfig } from './app.setup';
import { startTracing } from './observability/tracing';

async function bootstrap() {
  startTracing();
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });
  configureApp(app);
  app.enableShutdownHooks();
  for (const warning of missingConfig()) Logger.warn(warning, 'Config');
  await app.listen(process.env.PORT ?? 3001);
}
bootstrap();
