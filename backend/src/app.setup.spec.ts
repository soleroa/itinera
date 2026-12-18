import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { missingConfig } from './app.setup';
import { RunningApp, startApp } from './e2e/harness';

describe('missingConfig', () => {
  it('lists everything an empty environment lacks', () => {
    assert.equal(missingConfig({}).length, 6);
  });

  it('says nothing when everything is set', () => {
    const env = {
      SERPAPI_KEY: 'k',
      GOOGLE_MAPS_API_KEY: 'k',
      DATABASE_URL: 'postgres://x',
      ANTHROPIC_API_KEY: 'k',
      GROQ_API_KEY: 'k',
      CORS_ORIGIN: 'https://itinera.example.com',
    };
    assert.deepEqual(missingConfig(env), []);
  });

  it('accepts an auth token in place of the Anthropic key', () => {
    assert.ok(!missingConfig({ ANTHROPIC_AUTH_TOKEN: 't' }).some((m) => m.includes('ANTHROPIC')));
  });
});

describe('configureApp (the app as main.ts sets it up)', () => {
  let app: RunningApp | undefined;
  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  it('sends security headers and does not announce Express', async () => {
    app = await startApp();
    const { headers } = await app.call('GET', '/trips/parse');
    assert.equal(headers.get('x-content-type-options'), 'nosniff');
    assert.equal(headers.get('x-frame-options'), 'SAMEORIGIN');
    assert.match(headers.get('strict-transport-security') ?? '', /max-age=/);
    assert.ok(headers.get('content-security-policy'));
    assert.equal(headers.get('x-powered-by'), null);
  });

  it('allows any origin without an allowlist, and only the listed ones with it', async () => {
    app = await startApp();
    const open = await app.call('GET', '/trips/parse', undefined, { Origin: 'https://anywhere.example' });
    assert.equal(open.headers.get('access-control-allow-origin'), '*');
    await app.close();

    app = await startApp({}, 1000, 0, { CORS_ORIGIN: 'https://itinera.example.com, https://www.itinera.example.com' });
    const ok = await app.call('GET', '/trips/parse', undefined, { Origin: 'https://www.itinera.example.com' });
    assert.equal(ok.headers.get('access-control-allow-origin'), 'https://www.itinera.example.com');
    const bad = await app.call('GET', '/trips/parse', undefined, { Origin: 'https://evil.example' });
    assert.equal(bad.headers.get('access-control-allow-origin'), null);
  });

  it('accepts a saved trip of a few hundred kilobytes and refuses a body over 1 MB', async () => {
    app = await startApp();
    const trip = (bytes: number) => ({
      trip: { scope: 'full', stops: [{ city: 'Rome', nights: 3 }], departure: '2027-05-10', returnDate: '2027-05-13' },
      option: { level: 'cheapest', flight: null, accommodations: [{ name: 'Hotel' }], total: 900 },
      plan: [{ places: ['x'.repeat(bytes)], itinerary: null }],
    });
    // Over the per-trip cap (400 kB) but under the body limit: the service refuses it, not the parser.
    assert.equal((await app.call('POST', '/trips/saved', trip(300_000))).status, 201);
    assert.equal((await app.call('POST', '/trips/saved', trip(450_000))).status, 400);
    assert.equal((await app.call('POST', '/trips/saved', trip(1_200_000))).status, 413);
  });
});
