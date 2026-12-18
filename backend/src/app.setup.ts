import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';

/**
 * Everything `main.ts` puts around the Nest app, in one place so the tests run the same setup.
 * The app must be created with `bodyParser: false`: the JSON limit is set here.
 */
export function configureApp(app: NestExpressApplication, env: NodeJS.ProcessEnv = process.env): void {
  // Security headers (no sniffing, no framing, HSTS, a locked-down CSP...): this is a JSON API, nothing in it needs more.
  app.use(helmet());
  // A saved trip carries its built itinerary, so the JSON limit is above Express's 100 kb default.
  app.useBodyParser('json', { limit: '1mb' });
  // CORS_ORIGIN is a comma-separated allowlist; without it every origin is allowed (development).
  const origins = env.CORS_ORIGIN?.split(',').map((o) => o.trim()).filter(Boolean);
  app.enableCors(origins?.length ? { origin: origins } : undefined);
  // Behind a proxy (Render, Fly, nginx...) the client IP comes from X-Forwarded-For; the rate limit needs it.
  if (env.TRUST_PROXY) app.set('trust proxy', 1);
}

/** What the app cannot do with the environment it was started in, for a warning at boot. */
export function missingConfig(env: NodeJS.ProcessEnv = process.env): string[] {
  const missing: string[] = [];
  if (!env.SERPAPI_KEY) missing.push('SERPAPI_KEY is not set: hotel and stay searches will fail.');
  if (!env.GOOGLE_MAPS_API_KEY) {
    missing.push('GOOGLE_MAPS_API_KEY is not set: city suggestions and itineraries will fail.');
  }
  if (!env.DATABASE_URL) missing.push('DATABASE_URL is not set: trips will not be saved on the server.');
  if (!env.ANTHROPIC_API_KEY && !env.ANTHROPIC_AUTH_TOKEN) {
    missing.push('ANTHROPIC_API_KEY is not set: describing a trip in words is off.');
  }
  if (!env.GROQ_API_KEY) missing.push('GROQ_API_KEY is not set: the chat is off.');
  if (!env.CORS_ORIGIN) missing.push('CORS_ORIGIN is not set: any website may call this API.');
  return missing;
}
