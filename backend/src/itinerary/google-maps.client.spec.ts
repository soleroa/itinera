import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { GoogleMapsClient } from './google-maps.client';
import { SerpApiHotelsClient } from '../tools/serpapi-hotels-client';

const realFetch = globalThis.fetch;
let calls: Array<{ url: string; body?: string }>;

function mockFetch(respond: (url: string) => { status?: number; json: unknown }) {
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), body: init?.body as string | undefined });
    const { status = 200, json } = respond(String(url));
    return new Response(JSON.stringify(json), { status });
  }) as typeof fetch;
}

beforeEach(() => {
  calls = [];
  process.env.GOOGLE_MAPS_API_KEY = 'test-key';
  process.env.SERPAPI_KEY = 'test-key';
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

describe('GoogleMapsClient', () => {
  it('maps autocomplete predictions and caches repeated queries', async () => {
    mockFetch(() => ({
      json: {
        suggestions: [
          {
            placePrediction: {
              placeId: 'p1',
              types: ['locality'],
              structuredFormat: {
                mainText: { text: 'Bariloche' },
                secondaryText: { text: 'Río Negro, Argentina' },
              },
            },
          },
        ],
      },
    }));
    const client = new GoogleMapsClient();
    const first = await client.autocompleteCities('Bari');
    await client.autocompleteCities('bari');
    assert.deepEqual(first, [
      { id: 'p1', name: 'Bariloche', detail: 'Río Negro, Argentina', kind: 'city' },
    ]);
    assert.equal(calls.length, 1, 'second call must come from the cache');
  });

  it('qualifies a city that shares its name with others, and no other', async () => {
    const prediction = (placeId: string, name: string, detail: string, types: string[]) => ({
      placePrediction: {
        placeId,
        types,
        structuredFormat: { mainText: { text: name }, secondaryText: { text: detail } },
      },
    });
    mockFetch(() => ({
      json: {
        suggestions: [
          prediction('a', 'Córdoba', 'Andalusia, Spain', ['locality']),
          prediction('b', 'Córdoba', 'Córdoba Province, Argentina', ['locality']),
          prediction('c', 'Bariloche', 'Río Negro, Argentina', ['locality']),
          prediction('d', 'Santiago', 'Chile', ['country']),
        ],
      },
    }));
    const found = await new GoogleMapsClient().autocompleteCities('Cord');
    assert.deepEqual(found.map((c) => c.name), ['Córdoba, Spain', 'Córdoba, Argentina', 'Bariloche', 'Santiago']);
    assert.equal(found[0].detail, 'Andalusia, Spain');
  });

  it('resolves a place and caches it', async () => {
    mockFetch(() => ({
      json: {
        places: [
          {
            id: 'x',
            displayName: { text: 'Cerro Campanario' },
            formattedAddress: 'Bariloche',
            types: [],
            location: { latitude: -41.1, longitude: -71.3 },
          },
        ],
      },
    }));
    const client = new GoogleMapsClient();
    const place = await client.findPlace('Cerro Campanario, Bariloche');
    await client.findPlace('Cerro Campanario, Bariloche');
    assert.equal(place?.lat, -41.1);
    assert.equal(calls.length, 1);
  });

  it('does not cache a failed call', async () => {
    let fail = true;
    mockFetch(() => (fail ? { status: 500, json: {} } : { json: { places: [] } }));
    const client = new GoogleMapsClient();
    await assert.rejects(client.findPlace('Somewhere'), /Google Places responded 500/);
    fail = false;
    assert.equal(await client.findPlace('Somewhere'), null);
  });

  it('returns null when there is no route and parses durations', async () => {
    mockFetch(() => ({ json: {} }));
    const client = new GoogleMapsClient();
    assert.equal(await client.route({ lat: 0, lng: 0 }, { lat: 1, lng: 1 }, 'TRANSIT'), null);

    mockFetch(() => ({
      json: { routes: [{ duration: '600s', distanceMeters: 1200, legs: [{ steps: [] }] }] },
    }));
    const route = await client.route({ lat: 0, lng: 0 }, { lat: 2, lng: 2 }, 'WALK');
    assert.equal(route?.seconds, 600);
    assert.equal(route?.meters, 1200);
  });

  it('fails clearly without an API key', async () => {
    delete process.env.GOOGLE_MAPS_API_KEY;
    await assert.rejects(new GoogleMapsClient().findPlace('x'), /GOOGLE_MAPS_API_KEY/);
  });
});

describe('SerpApiHotelsClient', () => {
  it('returns properties and caches identical searches', async () => {
    mockFetch(() => ({ json: { properties: [{ name: 'Hotel A' }] } }));
    const client = new SerpApiHotelsClient();
    const a = await client.search('Rome', '2026-12-01', '2026-12-05', 2);
    await client.search('rome', '2026-12-01', '2026-12-05', 2);
    assert.equal(a[0].name, 'Hotel A');
    assert.equal(calls.length, 1);
    await client.search('Rome', '2026-12-01', '2026-12-06', 2);
    assert.equal(calls.length, 2, 'different dates are a different search');
  });

  it('surfaces SerpApi errors without leaking the key', async () => {
    mockFetch(() => ({ status: 429, json: { error: 'Rate limited' } }));
    await assert.rejects(
      new SerpApiHotelsClient().search('Rome', '2026-12-01', '2026-12-05', 2),
      (error: Error) => /429.*Rate limited/.test(error.message) && !error.message.includes('test-key'),
    );
  });
});

describe('topAttractions by interest', () => {
  const place = {
    id: 'p',
    displayName: { text: 'Playa' },
    types: [],
    rating: 4.7,
    userRatingCount: 900,
    location: { latitude: 1, longitude: 1 },
  };

  it('searches Places with the interest query and caches per interest', async () => {
    mockFetch(() => ({ json: { places: [place] } }));
    const client = new GoogleMapsClient();
    await client.topAttractions('Rio', 10, 'beaches');
    await client.topAttractions('Rio', 10, 'beaches');
    await client.topAttractions('Rio', 10);
    assert.equal(calls.length, 2, 'beaches cached; general ranking is a separate search');
    assert.match(calls[0].body!, /best beaches in Rio/);
    assert.doesNotMatch(calls[0].body!, /includedType/);
    assert.match(calls[1].body!, /top tourist attractions in Rio/);
  });
});
