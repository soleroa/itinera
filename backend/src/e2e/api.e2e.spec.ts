import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryStore, RunningApp, startApp } from './harness';

let app: RunningApp | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

const start = async (...args: Parameters<typeof startApp>) => (app = await startApp(...args));

const flight = (airline: string, totalPrice: number, stops = 0) => ({
  airline,
  totalPrice,
  currency: 'USD',
  stops,
  outboundDeparture: '2027-05-10T08:00:00-03:00',
  outboundArrival: '2027-05-10T11:00:00-03:00',
  link: `https://flights.test/${airline}`,
});
const stay = (name: string, totalPrice: number, rating = 4.4) => ({
  name,
  type: 'hotel' as const,
  rating,
  totalPrice,
  pricePerNight: totalPrice / 10,
  currency: 'USD',
  link: `https://hotels.test/${name}`,
});

const trip = {
  origin: 'Buenos Aires',
  destination: 'Rome',
  departure: '2027-05-10',
  returnDate: '2027-05-20',
  travelers: 2,
  maxBudget: 5000,
};

describe('POST /trips/options', () => {
  it('returns options that fit the budget, searching flights and stays with the right inputs', async () => {
    const calls: Array<Record<string, any>> = [];
    await start({
      flights: {
        execute: async (input) => {
          calls.push({ tool: 'flights', ...input });
          return { flights: [flight('Cheap', 700), flight('Fast', 1100), flight('Pricey', 2400)] };
        },
      },
      accommodation: {
        execute: async (input) => {
          calls.push({ tool: 'stay', ...input });
          return { accommodations: [stay('Budget Inn', 600, 3.9), stay('Grand', 1800, 4.8)] };
        },
      },
    });

    const res = await app!.call('POST', '/trips/options', trip);
    assert.equal(res.status, 201);
    assert.equal(res.body.status, 'ok');
    assert.ok(res.body.options.length >= 1);
    for (const option of res.body.options) {
      assert.ok(option.total <= 5000, 'every option fits the budget');
      assert.equal(option.total, option.flight.totalPrice + option.accommodations[0].totalPrice);
    }
    assert.match(res.body.notice, /flight \+ accommodation only/);
    assert.equal(res.body.flights.filter((f: any) => f.recommended).length, 1);

    const flights = calls.find((c) => c.tool === 'flights')!;
    assert.deepEqual(
      [flights.origin, flights.destination, flights.departureDate, flights.returnDate, flights.passengers],
      ['Buenos Aires', 'Rome', '2027-05-10', '2027-05-20', 2],
    );
    const stays = calls.filter((c) => c.tool === 'stay');
    assert.equal(stays.length, 1);
    assert.deepEqual([stays[0].city, stays[0].checkIn, stays[0].checkOut], ['Rome', '2027-05-10', '2027-05-20']);
  });

  it('reports the shortfall and still shows the closest options when the budget is too low', async () => {
    await start({
      flights: { execute: async () => ({ flights: [flight('A', 1500)] }) },
      accommodation: { execute: async () => ({ accommodations: [stay('B', 1500)] }) },
    });
    const res = await app!.call('POST', '/trips/options', { ...trip, maxBudget: 2000 });
    assert.equal(res.status, 201);
    assert.equal(res.body.status, 'over_budget');
    assert.equal(res.body.shortfall, 1000);
    assert.equal(res.body.cheapest.total, 3000);
    assert.ok(res.body.options.length >= 1);
  });

  it('plans a multi-city trip: one stay search per city, flying into the first and out of the last', async () => {
    const stayCalls: Array<Record<string, any>> = [];
    const flightCalls: Array<Record<string, any>> = [];
    await start({
      flights: { execute: async (i) => (flightCalls.push(i), { flights: [flight('Open-jaw', 900)] }) },
      accommodation: {
        execute: async (i) => (stayCalls.push(i), { accommodations: [stay(`Hotel in ${i.city}`, 400)] }),
      },
    });
    const res = await app!.call('POST', '/trips/options', {
      ...trip,
      destination: undefined,
      stops: [
        { city: 'Rome', nights: 4 },
        { city: 'Florence', nights: 3 },
        { city: 'Venice', nights: 3 },
      ],
    });
    assert.equal(res.status, 201);
    assert.deepEqual(stayCalls.map((c) => [c.city, c.checkIn, c.checkOut]), [
      ['Rome', '2027-05-10', '2027-05-14'],
      ['Florence', '2027-05-14', '2027-05-17'],
      ['Venice', '2027-05-17', '2027-05-20'],
    ]);
    assert.equal(flightCalls[0].destination, 'Rome');
    assert.equal(flightCalls[0].returnFrom, 'Venice');
    assert.equal(res.body.options[0].accommodations.length, 3);
    assert.equal(res.body.stays.length, 3);
  });

  it('passes the returns of an open-jaw flight through to the traveler, and the pick survives saving', async () => {
    const returns = [
      { airline: 'Dawn', price: 200, stops: 1, departure: '2027-05-20T06:00:00+02:00', arrival: '2027-05-20T09:30:00+02:00' },
      { airline: 'Dusk', price: 410, stops: 0, departure: '2027-05-20T20:00:00+02:00', arrival: '2027-05-20T23:30:00+02:00' },
    ];
    await start({
      flights: {
        execute: async () => ({
          flights: [{ ...flight('Out', 700), outboundPrice: 500, totalPrice: 700, returnFlight: returns[0], returns }],
        }),
      },
      accommodation: {
        execute: async (i) => ({ accommodations: [stay(`Hotel in ${i.city}`, 300)] }),
      },
    });
    const res = await app!.call('POST', '/trips/options', {
      ...trip,
      destination: undefined,
      stops: [{ city: 'Rome', nights: 5 }, { city: 'Venice', nights: 5 }],
    });
    assert.equal(res.status, 201);
    assert.deepEqual(res.body.flights[0].returns.map((r: any) => r.airline), ['Dawn', 'Dusk']);
    assert.equal(res.body.options[0].flight.returnFlight.airline, 'Dawn');

    // The traveler picks the other return; the saved trip keeps that choice.
    const chosen = { ...res.body.flights[0], totalPrice: 910, returnFlight: returns[1], returns: undefined };
    const created = await app!.call('POST', '/trips/saved', {
      trip: { scope: 'full', stops: [{ city: 'Rome', nights: 5 }, { city: 'Venice', nights: 5 }], departure: '2027-05-10', returnDate: '2027-05-20' },
      option: { level: 'custom', flight: chosen, accommodations: [{}, {}], total: 1510 },
      plan: [{ places: null, itinerary: null }, { places: null, itinerary: null }],
    });
    const saved = await app!.call('GET', `/trips/saved/${created.body.id}`);
    assert.equal(saved.body.option.flight.returnFlight.airline, 'Dusk');
    assert.equal(saved.body.option.flight.returns, undefined);
  });

  it('flights only does not search for stays', async () => {
    let staySearches = 0;
    await start({
      flights: { execute: async () => ({ flights: [flight('A', 800)] }) },
      accommodation: { execute: async () => (staySearches++, { accommodations: [] }) },
    });
    const res = await app!.call('POST', '/trips/options', { ...trip, scope: 'flights' });
    assert.equal(res.status, 201);
    assert.equal(staySearches, 0);
    assert.match(res.body.notice, /flights only/);
  });

  it('answers 400 with a reason for every kind of bad input, and never calls the APIs', async () => {
    let outside = 0;
    await start({
      flights: { execute: async () => (outside++, { flights: [] }) },
      accommodation: { execute: async () => (outside++, { accommodations: [] }) },
    });
    const bad: Array<[string, unknown, RegExp]> = [
      ['no origin', { ...trip, origin: '' }, /origin and destination/],
      ['bad date', { ...trip, departure: '10/05/2027' }, /YYYY-MM-DD/],
      ['return before departure', { ...trip, returnDate: '2027-05-01' }, /after departure/],
      ['too long', { ...trip, returnDate: '2027-07-20' }, /at most 30 nights/],
      ['no travelers', { ...trip, travelers: 0 }, /travelers/],
      ['negative budget', { ...trip, maxBudget: -5 }, /maxBudget/],
      ['unknown scope', { ...trip, scope: 'cruise' }, /scope/],
      ['nights do not add up', { ...trip, stops: [{ city: 'Rome', nights: 3 }] }, /must add up/],
      ['array body', [], /JSON object/],
    ];
    for (const [name, body, message] of bad) {
      const res = await app!.call('POST', '/trips/options', body);
      assert.equal(res.status, 400, name);
      assert.match(String(res.body.message), message, name);
    }
    assert.equal(outside, 0);
  });

  it('reports every request to analytics without leaking the trip', async () => {
    await start({
      flights: { execute: async () => ({ flights: [flight('A', 800)] }) },
      accommodation: { execute: async () => ({ accommodations: [stay('B', 500)] }) },
    });
    await app!.call('POST', '/trips/options', trip, { 'X-PostHog-Distinct-Id': 'visitor-1' });
    await app!.call('POST', '/trips/options', { ...trip, origin: '' });
    assert.deepEqual(app!.fakes.events.map((e) => [e.properties?.route, e.properties?.ok, e.properties?.status]), [
      ['POST /trips/options', true, undefined],
      ['POST /trips/options', false, 400],
    ]);
    const sent = JSON.stringify(app!.fakes.events);
    assert.ok(!sent.includes('Rome') && !sent.includes('Buenos Aires') && !sent.includes('2027'));
  });
});

describe('places and itinerary endpoints', () => {
  const here = { id: 'h', name: 'Hotel', address: '', types: [], lat: 0, lng: 0 };
  const place = (name: string, lng: number) => ({ id: name, name, address: '', types: [], lat: 0, lng });

  it('autocomplete: ignores short input and caps the suggestions', async () => {
    const asked: string[] = [];
    await start({
      maps: {
        autocompleteCities: async (q: string) => (
          asked.push(q),
          Array.from({ length: 9 }, (_, i) => ({ id: `${i}`, name: `City ${i}`, detail: '', kind: 'city' }))
        ),
      },
    });
    assert.deepEqual((await app!.call('GET', '/trips/places/autocomplete?q=r')).body, { suggestions: [] });
    assert.deepEqual((await app!.call('GET', '/trips/places/autocomplete')).body, { suggestions: [] });
    const res = await app!.call('GET', '/trips/places/autocomplete?q=%20rome%20');
    assert.equal(res.status, 200);
    assert.equal(res.body.suggestions.length, 6);
    assert.deepEqual(asked, ['rome']);
  });

  it('suggest: clamps the count, passes the interest, rejects an unknown one', async () => {
    const asked: unknown[][] = [];
    await start({ maps: { topAttractions: async (...a: unknown[]) => (asked.push(a), [place('Colosseum', 1)]) } });

    const ok = await app!.call('POST', '/trips/places/suggest', { destination: 'Rome', count: 500, interest: 'museums' });
    assert.equal(ok.status, 201);
    assert.equal(ok.body.places[0].name, 'Colosseum');
    assert.deepEqual(asked[0], ['Rome', 20, 'museums']);

    await app!.call('POST', '/trips/places/suggest', { destination: 'Rome' });
    assert.deepEqual(asked[1], ['Rome', 8, undefined]);

    const bad = await app!.call('POST', '/trips/places/suggest', { destination: 'Rome', interest: 'casinos' });
    assert.equal(bad.status, 400);
    assert.match(bad.body.message, /interest must be one of/);
    assert.equal((await app!.call('POST', '/trips/places/suggest', {})).status, 400);
  });

  it('builds a day-by-day itinerary from the hotel, with a leg per stop', async () => {
    const known: Record<string, any> = {
      Hotel: here,
      Museum: place('Museum', 0.01),
      Park: place('Park', 0.02),
    };
    await start({
      maps: {
        findPlace: async (q: string) => Object.entries(known).find(([n]) => q.startsWith(n))?.[1] ?? null,
        route: async (_f: unknown, _t: unknown, mode: string) => ({ mode, seconds: 600, meters: 800, steps: [] }),
      },
    });
    const res = await app!.call('POST', '/trips/itinerary', {
      destination: 'Rome',
      hotel: 'Hotel',
      days: 1,
      places: ['Museum', 'Park', 'Atlantis'],
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.hotel.name, 'Hotel');
    assert.deepEqual(res.body.unresolved, ['Atlantis']);
    assert.equal(res.body.days.length, 1);
    assert.deepEqual(res.body.days[0].stops.map((s: any) => s.place.name), ['Museum', 'Park']);
    assert.equal(res.body.days[0].stops[0].leg.from, 'Hotel');
    assert.equal(res.body.days[0].stops[0].leg.mode, 'TRANSIT');
  });

  it('itinerary: rejects bad input and an unknown hotel', async () => {
    await start({ maps: { findPlace: async () => null } });
    const post = (body: unknown) => app!.call('POST', '/trips/itinerary', body);
    assert.equal((await post({ destination: 'Rome', hotel: 'H', days: 0, places: ['x'] })).status, 400);
    assert.equal((await post({ destination: 'Rome', hotel: 'H', days: 2, places: [] })).status, 400);
    assert.equal((await post({ destination: 'Rome', days: 2, places: ['x'] })).status, 400);
    const res = await post({ destination: 'Rome', hotel: 'Ghost', days: 2, places: ['x'] });
    assert.equal(res.status, 400);
    assert.match(res.body.message, /Could not locate the hotel "Ghost"/);
  });

  it('transfer: prefers public transport, falls back to driving', async () => {
    await start({
      maps: {
        findPlace: async (q: string) => place(q, q === 'Rome' ? 0 : 1),
        route: async (_f: unknown, _t: unknown, mode: string) =>
          mode === 'TRANSIT' ? null : { mode, seconds: 3 * 3600, meters: 280_000, steps: [] },
      },
    });
    const res = await app!.call('POST', '/trips/transfer', { from: 'Rome', to: 'Florence' });
    assert.equal(res.status, 201);
    assert.equal(res.body.leg.mode, 'DRIVE');
    assert.equal(res.body.leg.minutes, 180);
    assert.equal((await app!.call('POST', '/trips/transfer', { from: 'Rome' })).status, 400);
  });
});

describe('saved trips: the share-link life cycle', () => {
  const saved = {
    trip: { scope: 'full', origin: 'Buenos Aires', stops: [{ city: 'Rome', nights: 3 }], departure: '2027-05-10', returnDate: '2027-05-13' },
    option: { level: 'cheapest', flight: null, accommodations: [{ name: 'Hotel' }], total: 900 },
    plan: [{ places: ['Colosseum'], itinerary: null }],
  };

  it('create → share → edit → delete, with the edit key guarding changes', async () => {
    await start();
    const created = await app!.call('POST', '/trips/saved', saved);
    assert.equal(created.status, 201);
    const { id, editKey } = created.body;
    assert.match(id, /^[0-9a-f-]{36}$/);

    // Anyone with the link can read it, and the key is never part of the answer.
    const shared = await app!.call('GET', `/trips/saved/${id}`);
    assert.equal(shared.status, 200);
    assert.deepEqual(shared.body.plan, saved.plan);
    assert.ok(!JSON.stringify(shared.body).includes(editKey));

    const plan = [{ places: ['Colosseum', 'Pantheon'], itinerary: null }];
    for (const headers of [{} as Record<string, string>, { 'X-Edit-Key': 'wrong' }]) {
      assert.equal((await app!.call('PUT', `/trips/saved/${id}`, { plan }, headers)).status, 403);
      assert.equal((await app!.call('DELETE', `/trips/saved/${id}`, undefined, headers)).status, 403);
    }
    assert.deepEqual((await app!.call('GET', `/trips/saved/${id}`)).body.plan, saved.plan, 'untouched');

    assert.equal((await app!.call('PUT', `/trips/saved/${id}`, { plan }, { 'X-Edit-Key': editKey })).status, 204);
    assert.deepEqual((await app!.call('GET', `/trips/saved/${id}`)).body.plan, plan);

    assert.equal((await app!.call('DELETE', `/trips/saved/${id}`, undefined, { 'X-Edit-Key': editKey })).status, 204);
    assert.equal((await app!.call('GET', `/trips/saved/${id}`)).status, 404);
  });

  it('rejects malformed trips, a malformed id and an unknown trip', async () => {
    await start();
    assert.equal((await app!.call('POST', '/trips/saved', { ...saved, trip: { stops: [] } })).status, 400);
    assert.equal((await app!.call('POST', '/trips/saved', [])).status, 400);
    assert.equal((await app!.call('GET', '/trips/saved/not-a-uuid')).status, 400);
    assert.equal((await app!.call('GET', '/trips/saved/3f1c2a8e-9b1d-4c55-8a39-0f6d7b2e4a10')).status, 404);
    assert.equal((await app!.call('PUT', '/trips/saved/3f1c2a8e-9b1d-4c55-8a39-0f6d7b2e4a10', { plan: saved.plan })).status, 404);
  });

  it('answers 503 on every route when the server has no database', async () => {
    await start({ store: new MemoryStore(false) });
    const id = '3f1c2a8e-9b1d-4c55-8a39-0f6d7b2e4a10';
    assert.equal((await app!.call('POST', '/trips/saved', saved)).status, 503);
    assert.equal((await app!.call('GET', `/trips/saved/${id}`)).status, 503);
    assert.equal((await app!.call('PUT', `/trips/saved/${id}`, { plan: saved.plan })).status, 503);
    assert.equal((await app!.call('DELETE', `/trips/saved/${id}`)).status, 503);
  });

  it('limits creation to 10 per minute per client', async () => {
    await start();
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) statuses.push((await app!.call('POST', '/trips/saved', saved)).status);
    assert.equal(statuses.filter((s) => s === 201).length, 10);
    assert.deepEqual(statuses.slice(10), [429, 429]);
  });
});

describe('rate limiting', () => {
  it('answers 429 beyond the per-IP limit, on any route', async () => {
    await start({ maps: { autocompleteCities: async () => [] } }, 3);
    const statuses: number[] = [];
    for (let i = 0; i < 5; i++) statuses.push((await app!.call('GET', '/trips/places/autocomplete?q=rome')).status);
    assert.deepEqual(statuses, [200, 200, 200, 429, 429]);
  });
});

describe('POST /trips/parse', () => {
  const understood = {
    scope: 'full',
    origin: 'Buenos Aires',
    stops: [{ city: 'Rome', nights: null }, { city: 'Florence', nights: null }],
    departure: '2099-05-10',
    returnDate: '2099-05-17',
    travelers: 2,
    maxBudgetUsd: 4000,
    note: 'We picked Rome and Florence for Italy.',
  };

  it('turns a sentence into form fields, after sanitizing the model answer', async () => {
    const seen: Array<Record<string, any>> = [];
    await start({
      parser: { parse: async (params) => (seen.push(params), { parsed_output: { ...understood, travelers: 99 }, stop_reason: 'end_turn' }) },
    });
    assert.deepEqual((await app!.call('GET', '/trips/parse')).body, { enabled: true });

    const res = await app!.call('POST', '/trips/parse', { text: 'A week in Italy in May for two, 4000 dollars' });
    assert.equal(res.status, 201);
    assert.equal(res.body.trip.origin, 'Buenos Aires');
    assert.equal(res.body.trip.travelers, null, 'an impossible number of travelers is dropped');
    assert.deepEqual(res.body.trip.stops.map((s: any) => s.city), ['Rome', 'Florence']);
    assert.match(seen[0].messages[0].content, /A week in Italy in May/);
  });

  it('is off without a key: the status says so and parsing answers 503', async () => {
    await start();
    assert.deepEqual((await app!.call('GET', '/trips/parse')).body, { enabled: false });
    assert.equal((await app!.call('POST', '/trips/parse', { text: 'A week in Rome in May' })).status, 503);
  });

  it('rejects bad text before spending a model call', async () => {
    let calls = 0;
    await start({ parser: { parse: async () => (calls++, { parsed_output: understood }) } });
    for (const body of [{}, { text: 'hi' }, { text: 'x'.repeat(700) }, [], { text: 12345678 }]) {
      assert.equal((await app!.call('POST', '/trips/parse', body)).status, 400);
    }
    assert.equal(calls, 0);
  });

  it('answers 422 when it cannot read a trip, and 502 when the model is down', async () => {
    await start({ parser: { parse: async () => ({ parsed_output: null, stop_reason: 'refusal' }) } });
    assert.equal((await app!.call('POST', '/trips/parse', { text: 'Something that is not a trip' })).status, 422);
    await app!.close();
    await start({ parser: { parse: async () => { throw new Error('boom'); } } });
    assert.equal((await app!.call('POST', '/trips/parse', { text: 'A week in Rome in May' })).status, 502);
  });

  it('limits each client to 10 parses a minute, since each one costs a model call', async () => {
    await start({ parser: { parse: async () => ({ parsed_output: understood }) } });
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) statuses.push((await app!.call('POST', '/trips/parse', { text: 'A week in Rome in May' })).status);
    assert.equal(statuses.filter((s) => s === 201).length, 10);
    assert.deepEqual(statuses.slice(10), [429, 429]);
  });
});
