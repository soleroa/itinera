import { describe, expect, it, vi } from 'vitest';
import { ParseError, parseTrip, parsingAvailable } from './parse-client';
import { json, stubFetch } from '../test/fixtures';

const trip = { scope: 'full', origin: null, stops: [], departure: null, returnDate: null, travelers: null, maxBudgetUsd: null, note: null };

describe('parsingAvailable', () => {
  it('is true only when the server says it is enabled', async () => {
    vi.stubGlobal('fetch', stubFetch([[() => true, () => json({ enabled: true })]]).fn);
    expect(await parsingAvailable()).toBe(true);
    vi.stubGlobal('fetch', stubFetch([[() => true, () => json({ enabled: false })]]).fn);
    expect(await parsingAvailable()).toBe(false);
  });

  it('is false when the server errors or cannot be reached', async () => {
    vi.stubGlobal('fetch', stubFetch([[() => true, () => json({}, 500)]]).fn);
    expect(await parsingAvailable()).toBe(false);
    vi.stubGlobal('fetch', async () => {
      throw new Error('offline');
    });
    expect(await parsingAvailable()).toBe(false);
  });
});

describe('parseTrip', () => {
  it('posts the text and returns the trip it understood', async () => {
    const { fn, calls } = stubFetch([[() => true, () => json({ trip })]]);
    vi.stubGlobal('fetch', fn);
    await expect(parseTrip('A week in Rome')).resolves.toEqual(trip);
    expect(calls[0].url).toBe('/trips/parse');
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ text: 'A week in Rome' });
  });

  it('turns failures into a ParseError a person can read', async () => {
    vi.stubGlobal('fetch', stubFetch([[() => true, () => json({ message: "We couldn't read a trip from that." }, 422)]]).fn);
    await expect(parseTrip('asdf asdf')).rejects.toThrow(new ParseError("We couldn't read a trip from that."));
    vi.stubGlobal('fetch', stubFetch([[() => true, () => json({}, 429)]]).fn);
    await expect(parseTrip('A week in Rome')).rejects.toThrow(/wait a minute/);
    vi.stubGlobal('fetch', stubFetch([[() => true, () => new Response('boom', { status: 502 })]]).fn);
    await expect(parseTrip('A week in Rome')).rejects.toThrow('The backend responded 502');
    vi.stubGlobal('fetch', async () => {
      throw new Error('offline');
    });
    await expect(parseTrip('A week in Rome')).rejects.toThrow('Could not reach the backend.');
  });
});
