import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';

async function bootstrap() {
  // A saved trip carries its built itinerary, so the JSON limit is above Express's 100 kb default.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });
  app.useBodyParser('json', { limit: '1mb' });
  // CORS_ORIGIN is a comma-separated allowlist; without it every origin is allowed (development).
  const origins = process.env.CORS_ORIGIN?.split(',').map((o) => o.trim()).filter(Boolean);
  app.enableCors(origins?.length ? { origin: origins } : undefined);
  // Behind a proxy (Render, Fly, nginx...) the client IP comes from X-Forwarded-For; the rate limit needs it.
  if (process.env.TRUST_PROXY) app.set('trust proxy', 1);
  await app.listen(process.env.PORT ?? 3001);
}
bootstrap();
