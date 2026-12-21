import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { startApp } from '../e2e/harness';
import { ChatEvent, ChatService } from './chat.service';
import { ChatTools } from './chat.tools';
import { destinationsFor, findDestination } from './destinations';
import { holidayTrip, upcomingHolidays } from './holidays';
import type { ChatModel, ModelMessage, ModelReply } from './groq.client';

const flight = (totalPrice: number) => ({
  airline: 'Test Air',
  totalPrice,
  currency: 'USD',
  stops: 1,
  outboundDeparture: '2027-03-15T10:00:00-03:00',
  outboundArrival: '2027-03-16T06:00:00+01:00',
  link: 'https://flights.example/x',
});

const call = (name: string, args: unknown): ModelReply => ({
  content: null,
  toolCalls: [{ id: 't1', type: 'function', function: { name, arguments: JSON.stringify(args) } }],
});
const say = (content: string): ModelReply => ({ content, toolCalls: [] });

/** A model that answers with the given replies in order and records what it was sent. */
function scripted(replies: ModelReply[]) {
  const seen: ModelMessage[][] = [];
  const model: ChatModel = {
    complete: async (messages) => {
      seen.push(structuredClone(messages));
      return replies.shift() ?? say('done');
    },
  };
  return { model, seen };
}

type Input = { destination: string; departureDate: string; returnDate?: string };

async function run(
  replies: ModelReply[],
  execute: (input: Input) => Promise<unknown>,
  hotels: (input: { city: string }) => Promise<unknown> = async () => ({ accommodations: [] }),
  asked = 'cheapest in Europe in March, 10 nights',
) {
  const { model, seen } = scripted(replies);
  const searches: Input[] = [];
  const tools = new ChatTools({
    execute: async (input: Input) => {
      searches.push(input);
      return execute(input);
    },
  } as never, { execute: hotels } as never);
  const events: ChatEvent[] = [];
  await new ChatService(model, tools).reply(
    [{ role: 'user', content: asked }],
    (e) => events.push(e),
    undefined,
    '2026-12-17',
  );
  return { events, searches, seen };
}

const COMPARE = { origin: 'Buenos Aires', travelers: 1, nights: 10, region: 'europe', month: '2027-03' };

describe('chat', () => {
  it('compares every city once, then tries more dates for the three cheapest', async () => {
    const prices: Record<string, number> = { LIS: 900, MAD: 950, OPO: 1000 };
    const { events, searches } = await run([call('compare_destinations', COMPARE), say('Lisbon.')], async (input) => {
      if (input.destination === 'BCN') throw new Error('blocked');
      const base = prices[input.destination] ?? 1500;
      // Madrid turns out cheapest once another date is tried.
      const cheaper = input.destination === 'MAD' && input.departureDate === '2027-03-04';
      return { flights: [flight(cheaper ? 800 : base)] };
    });

    // Barcelona fails twice: one search and its retry.
    assert.equal(searches.length, 14 + 1 + 3 * 3);
    const card = events.find((e) => e.type === 'card');
    assert.ok(card?.type === 'card' && card.card.kind === 'comparison');
    assert.deepEqual(
      card.card.rows.slice(0, 2).map((r) => [r.city, r.price, r.departure, r.returnDate]),
      [
        ['Madrid', 800, '2027-03-04', '2027-03-14'],
        ['Lisbon', 900, '2027-03-15', '2027-03-25'],
      ],
    );
    assert.deepEqual(card.card.failed, ['Barcelona']);
    const last = events[events.length - 1];
    assert.ok(last?.type === 'message' && last.text === 'Lisbon.' && last.memo?.includes('Madrid'));
  });

  it('adds a hotel to the cheapest flights and orders by the total', async () => {
    const stay = (name: string, totalPrice: number, rating: number) => ({ name, totalPrice, rating, currency: 'USD', link: 'x' });
    const flights: Record<string, number> = { BRC: 200, MDZ: 220, SLA: 240, IGR: 260 };
    const cities: string[] = [];
    const { events } = await run(
      [call('compare_destinations', { origin: 'Buenos Aires', travelers: 2, nights: 3, region: 'argentina', departure: '2027-07-08', max_budget_usd: 1500 }), say('Mendoza.')],
      async (input) => ({ flights: [flight(flights[input.destination] ?? 900)] }),
      async ({ city }) => {
        cities.push(city);
        const price = city === 'Mendoza, Argentina' ? 100 : 500;
        return { accommodations: [stay('Dump', 50, 2.1), stay('Nice', price, 4.3)] };
      },
    );

    assert.deepEqual(cities, ['Bariloche, Argentina', 'Mendoza, Argentina', 'Salta, Argentina', 'Puerto Iguazú, Argentina']);
    const card = events.find((e) => e.type === 'card');
    assert.ok(card?.type === 'card' && card.card.kind === 'comparison');
    assert.equal(card.card.maxBudget, 1500);
    assert.deepEqual(
      card.card.rows[0],
      { ...card.card.rows[0], city: 'Mendoza', price: 220, total: 320, stay: { name: 'Nice', rating: 4.3, price: 100, link: 'x' } },
    );
  });

  describe('search_stays', () => {
    const property = (name: string, totalPrice: number) => ({ name, totalPrice, pricePerNight: totalPrice / 4, rating: 4.4, currency: 'USD', type: 'hotel', link: 'x' });
    const ask = { city: 'Lisbon, Portugal', check_in: '2027-03-10', check_out: '2027-03-14', travelers: 2, query: 'Hotel Avenida Palace' };

    it('shows the property asked for by name, ignoring accents and order, and searches with the name', async () => {
      const searched: string[] = [];
      const { events, searches } = await run(
        [call('search_stays', ask), say('Ahí está.')],
        async () => ({ flights: [] }),
        async ({ city }) => {
          searched.push(city);
          return { accommodations: [property('Cheap Hostel', 100), property('Avenida Palace', 700), property('Hotel Avenída Palace Annex', 650)] };
        },
      );

      assert.deepEqual(searched, ['Hotel Avenida Palace, Lisbon, Portugal']);
      assert.equal(searches.length, 0);
      const card = events.find((e) => e.type === 'card');
      assert.ok(card?.type === 'card' && card.card.kind === 'stays');
      assert.equal(card.card.matched, true);
      assert.deepEqual(card.card.stays.map((s) => s.name), ['Avenida Palace', 'Hotel Avenída Palace Annex']);
    });

    it('says so when nothing carries the name, and shows the closest results as such', async () => {
      const { events, seen } = await run(
        [call('search_stays', ask), say('No lo encontré.')],
        async () => ({ flights: [] }),
        async () => ({ accommodations: [property('Other Inn', 300)] }),
      );

      const card = events.find((e) => e.type === 'card');
      assert.ok(card?.type === 'card' && card.card.kind === 'stays');
      assert.equal(card.card.matched, false);
      assert.deepEqual(card.card.stays.map((s) => s.name), ['Other Inn']);
      const told = seen[1][seen[1].length - 1];
      assert.ok(told?.role === 'tool' && told.content.includes('"foundByName":false'));
    });

    it('reports no results and rejects bad dates or more than three hotel searches', async () => {
      const none = await run([call('search_stays', { ...ask, query: undefined }), say('Nada.')], async () => ({ flights: [] }));
      assert.equal(none.events.some((e) => e.type === 'card'), false);

      const reversed = await run(
        [call('search_stays', { ...ask, check_out: '2027-03-09' }), say('Fechas.')],
        async () => ({ flights: [] }),
      );
      const bad = reversed.seen[1][reversed.seen[1].length - 1];
      assert.ok(bad?.role === 'tool' && bad.content.startsWith('Error: check_out'));

      let hotelSearches = 0;
      const { seen } = await run(
        [call('search_stays', ask), call('search_stays', ask), call('search_stays', ask), call('search_stays', ask), say('Listo.')],
        async () => ({ flights: [] }),
        async () => {
          hotelSearches++;
          return { accommodations: [property('Avenida Palace Hotel', 700)] };
        },
      );
      assert.equal(hotelSearches, 3);
      const last = seen[4][seen[4].length - 1];
      assert.ok(last?.role === 'tool' && last.content.startsWith('Error: The hotel search limit'));
    });
  });

  it('gives a bad tool call back to the model instead of searching', async () => {
    const { events, searches, seen } = await run(
      [call('search_flights', { origin: 'Buenos Aires', destination: 'Rome' }), say('When do you want to go?')],
      async () => ({ flights: [] }),
    );
    assert.equal(searches.length, 0);
    const answer = seen[1][seen[1].length - 1];
    assert.ok(answer?.role === 'tool' && answer.content.startsWith('Error: departure'));
    assert.deepEqual(events, [{ type: 'message', text: 'When do you want to go?' }]);
  });

  it('gives up when the model never stops calling tools', async () => {
    const { events } = await run(
      Array.from({ length: 10 }, () => call('nope', {})),
      async () => ({ flights: [] }),
    );
    assert.equal(events[events.length - 1]?.type, 'error');
  });

  it('streams JSON lines over HTTP and validates before streaming', async () => {
    const { model } = scripted([say('Where are you flying from?')]);
    const app = await startApp({ chat: model });
    try {
      assert.deepEqual((await app.call('GET', '/trips/chat')).body, { enabled: true });
      const res = await fetch(`${app.url}/trips/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: [{ role: 'user', content: 'hi' }] }),
      });
      assert.equal(res.headers.get('content-type'), 'application/x-ndjson; charset=utf-8');
      assert.deepEqual(JSON.parse((await res.text()).trim()), { type: 'message', text: 'Where are you flying from?' });
      assert.equal((await app.call('POST', '/trips/chat', { messages: [] })).status, 400);
    } finally {
      await app.close();
    }
  });

  it('knows the weekday of the next holidays', () => {
    assert.ok(upcomingHolidays('2026-12-18').includes('2027-07-09 Friday (Independencia)'));
  });

  it('puts the long weekend around a holiday, whatever its weekday', () => {
    assert.deepEqual(holidayTrip('2027-07-09'), { departure: '2027-07-08', returnDate: '2027-07-11' }); // Friday
    assert.deepEqual(holidayTrip('2027-05-24'), { departure: '2027-05-21', returnDate: '2027-05-24' }); // Monday
    assert.deepEqual(holidayTrip('2027-05-25'), { departure: '2027-05-21', returnDate: '2027-05-25' }); // Tuesday
  });

  it('takes the dates of a holiday trip from code, not from the model', async () => {
    const { searches } = await run(
      [call('compare_destinations', { origin: 'Buenos Aires', travelers: 2, region: 'short_haul', holiday: '2027-07-09', departure: '2027-07-15', nights: 7 }), say('ok')],
      async () => ({ flights: [flight(100)] }),
      undefined,
      'algo para el feriado del 9 de julio',
    );
    assert.equal(searches.length, 13);
    assert.ok(searches.every((s) => s.departureDate === '2027-07-08' && s.returnDate === '2027-07-11'));
  });

  it('keeps to places in season for a kind of trip', () => {
    const names = (month: number) => destinationsFor(undefined, 'beach', month).map((d) => d.city);
    assert.ok(names(2).includes('Mar del Plata') && names(2).includes('Florianópolis'));
    assert.ok(!names(7).includes('Mar del Plata') && names(7).includes('Cancún'));
    assert.deepEqual(destinationsFor('argentina', 'beach', 7), []);
    // Without a kind, a region compares only its usual cities.
    assert.equal(destinationsFor('europe').length, 14);
  });

  it('ignores a region and length the traveler never asked for', async () => {
    const { searches } = await run(
      [call('compare_destinations', { origin: 'Buenos Aires', travelers: 2, region: 'argentina', kind: 'beach', departure: '2027-02-10', nights: 3 }), say('ok')],
      async () => ({ flights: [flight(100)] }),
      undefined,
      'quiero playa en febrero, somos dos',
    );
    assert.equal(searches.length, 9);
    assert.ok(searches.every((s) => s.returnDate === '2027-02-17'));
  });

  it('tells the model when nothing is in season, without searching', async () => {
    const { searches, seen } = await run(
      [call('compare_destinations', { origin: 'Buenos Aires', travelers: 1, nights: 7, region: 'argentina', kind: 'beach', month: '2027-07' }), say('No.')],
      async () => ({ flights: [] }),
      undefined,
      'una playa en Argentina en julio',
    );
    assert.equal(searches.length, 0);
    const answer = seen[1][seen[1].length - 1];
    assert.ok(answer.role === 'tool' && answer.content.includes('in season'));
  });

  it('knows the country of a listed city, and does not mistake a namesake for it', () => {
    assert.equal(findDestination('Mendoza')?.stayCity, 'Mendoza, Argentina');
    assert.equal(findDestination('tucuman, argentina')?.airports, 'TUC');
    assert.equal(findDestination('Santiago, Spain'), undefined);
  });

  it('takes a month for a month, not for the holiday inside it', async () => {
    const { searches } = await run(
      [call('compare_destinations', { origin: 'Buenos Aires', travelers: 1, kind: 'beach', region: 'argentina', holiday: '2027-01-01' }), say('ok')],
      async () => ({ flights: [flight(100)] }),
      undefined,
      'playa en argentina en enero',
    );
    assert.ok(searches.length > 0 && searches.every((s) => s.departureDate.startsWith('2027-01')));
  });

  it('is off without a model', async () => {
    const app = await startApp();
    try {
      assert.deepEqual((await app.call('GET', '/trips/chat')).body, { enabled: false });
      assert.equal((await app.call('POST', '/trips/chat', { messages: [] })).status, 503);
    } finally {
      await app.close();
    }
  });
});
