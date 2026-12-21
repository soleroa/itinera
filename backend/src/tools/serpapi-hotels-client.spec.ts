import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, it } from 'node:test';
import { SerpApiHotelsClient } from './serpapi-hotels-client';

/** Answers every search with `body`, as SerpApi would. */
async function search(body: unknown) {
  const server = createServer((_req, res) => res.setHeader('content-type', 'application/json').end(JSON.stringify(body)));
  await new Promise<void>((done) => server.listen(0, done));
  const previous = { url: process.env.SERPAPI_BASE_URL, key: process.env.SERPAPI_KEY };
  process.env.SERPAPI_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}/search.json`;
  process.env.SERPAPI_KEY = 'test';
  try {
    return await new SerpApiHotelsClient().search('Hotel X, Lisbon', '2027-03-10', '2027-03-14', 2);
  } finally {
    process.env.SERPAPI_BASE_URL = previous.url;
    process.env.SERPAPI_KEY = previous.key;
    server.close();
  }
}

describe('SerpApiHotelsClient', () => {
  it('returns the list of properties', async () => {
    const found = await search({ properties: [{ name: 'A' }, { name: 'B' }] });
    assert.deepEqual(found.map((p) => p.name), ['A', 'B']);
  });

  it('returns the one property when the search names a single hotel', async () => {
    const found = await search({ type: 'hotel', name: 'Avenida Palace', rate_per_night: { extracted_lowest: 307 }, total_rate: { extracted_lowest: 1228 } });
    assert.deepEqual(found.map((p) => p.name), ['Avenida Palace']);
  });

  it('returns nothing when there is neither', async () => {
    assert.deepEqual(await search({ search_information: {} }), []);
  });
});
