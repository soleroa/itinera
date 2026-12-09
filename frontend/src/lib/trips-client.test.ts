import { describe, expect, it, vi } from 'vitest';
import { fetchTripOptions, TripsError } from './trips-client';
import { json, stubFetch, trip } from '../test/fixtures';

describe('fetchTripOptions', () => {
  it('posts the trip and returns the options', async () => {
    const answer = { status: 'ok', options: [], flights: [], stays: [], recommendationReason: '', notice: '' };
    const { fn, calls } = stubFetch([[() => true, () => json(answer)]]);
    vi.stubGlobal('fetch', fn);
    await expect(fetchTripOptions(trip)).resolves.toEqual(answer);
    expect(calls[0].url).toBe('/trips/options');
    expect(JSON.parse(String(calls[0].init?.body))).toMatchObject({
      origin: 'Buenos Aires',
      destination: 'Bariloche',
      travelers: 2,
      maxBudget: 2500,
    });
  });

  it('turns an API error into a TripsError carrying the server message', async () => {
    vi.stubGlobal('fetch', stubFetch([[() => true, () => json({ message: 'origin is required' }, 400)]]).fn);
    await expect(fetchTripOptions(trip)).rejects.toThrow(new TripsError('origin is required'));
  });

  it('falls back to the status when the error has no JSON body', async () => {
    vi.stubGlobal('fetch', stubFetch([[() => true, () => new Response('boom', { status: 502 })]]).fn);
    await expect(fetchTripOptions(trip)).rejects.toThrow('The backend responded 502');
  });
});
