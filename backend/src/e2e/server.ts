import { startApp } from './harness';

/**
 * The real backend with canned answers from Google and SerpApi, for the browser tests in
 * frontend/e2e: no keys, no network, no database. Run with `npm run e2e:server`.
 */
const port = Number(process.env.E2E_PORT ?? 3001);

const flight = (airline: string, totalPrice: number, stops: number) => ({
  airline,
  totalPrice,
  currency: 'USD',
  stops,
  outboundDeparture: '2027-05-10T08:40:00-03:00',
  outboundArrival: '2027-05-10T10:55:00-03:00',
  link: `https://flights.example/${airline}`,
});
const stay = (name: string, totalPrice: number, rating: number) => ({
  name,
  type: 'hotel' as const,
  rating,
  totalPrice,
  pricePerNight: Math.round(totalPrice / 10),
  currency: 'USD',
  link: `https://hotels.example/${encodeURIComponent(name)}`,
});

const back = (airline: string, price: number, stops: number, hour: number) => ({
  airline,
  price,
  stops,
  departure: `2027-05-20T${String(hour).padStart(2, '0')}:00:00+02:00`,
  arrival: `2027-05-20T${String(hour + 3).padStart(2, '0')}:30:00+02:00`,
});
const RETURNS = [back('Dawn Air', 200, 1, 6), back('Noon Air', 320, 0, 12), back('Dusk Air', 410, 0, 20)];

const CITIES = [
  { id: 'brc', name: 'Bariloche', detail: 'Río Negro, Argentina', kind: 'city' },
  { id: 'eze', name: 'Buenos Aires', detail: 'Argentina', kind: 'city' },
  { id: 'it', name: 'Italy', detail: '', kind: 'country' },
];
const place = (name: string, lat: number, lng: number, rating = 4.7) => ({
  id: name,
  name,
  address: `${name}, Bariloche`,
  types: [],
  lat,
  lng,
  rating,
  ratingCount: 2000,
});
const PLACES = [
  place('Cerro Catedral', -41.17, -71.44),
  place('Cerro Campanario', -41.12, -71.37),
  place('Llao Llao', -41.05, -71.53),
  place('Isla Victoria', -40.96, -71.52),
  place('Circuito Chico', -41.09, -71.5),
  place('Cerro Otto', -41.14, -71.37),
];
const HOTELS = ['Hotel Patagonia', 'Hostel Andino', 'Gran Lago'].map((name, i) => ({
  ...place(name, -41.13 - i * 0.001, -71.31),
  id: `hotel-${i}`,
}));

const isoIn = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

startApp(
  {
    // Stands in for Groq: compares Europe on the first message, then says so.
    chat: {
      complete: async (messages) =>
        messages[messages.length - 1].role === 'tool'
          ? { content: 'These are the cheapest of the cities I searched. Want to plan one?', toolCalls: [] }
          : {
              content: null,
              toolCalls: [
                {
                  id: 'compare',
                  type: 'function' as const,
                  function: {
                    name: 'compare_destinations',
                    arguments: JSON.stringify({ origin: 'Buenos Aires', travelers: 1, nights: 10, region: 'europe', departure: isoIn(60) }),
                  },
                },
              ],
            },
    },
    // Stands in for the model that reads "a week in Italy for two" (no key, no network): any
    // sentence that mentions the weather is "not a trip", anything else is the same Italian trip.
    parser: {
      parse: async (params) => {
        const request = String((params.messages as Array<{ content: string }>)[0].content);
        if (/weather/i.test(request)) return { parsed_output: null, stop_reason: 'refusal' };
        return {
          stop_reason: 'end_turn',
          parsed_output: {
            scope: 'full',
            origin: 'Buenos Aires',
            stops: [{ city: 'Rome', nights: null }, { city: 'Florence', nights: null }],
            departure: isoIn(60),
            returnDate: isoIn(66),
            travelers: 2,
            maxBudgetUsd: 6000,
            note: 'We picked Rome and Florence for Italy.',
          },
        };
      },
    },
    flights: {
      // Several cities: the way back is searched apart, so each flight offers a few returns to pick from.
      execute: async (input: Record<string, unknown>) => ({
        flights: [flight('Aerolineas', 600, 0), flight('Flybondi', 480, 1), flight('LATAM', 900, 0)].map((f) =>
          input.returnFrom
            ? { ...f, outboundPrice: f.totalPrice - 200, returnFlight: RETURNS[0], returns: RETURNS, totalPrice: f.totalPrice - 200 + RETURNS[0].price }
            : f,
        ),
      }),
    },
    accommodation: {
      execute: async () => ({
        accommodations: [stay('Hotel Patagonia', 700, 4.5), stay('Hostel Andino', 350, 4.0), stay('Gran Lago', 1500, 4.8)],
      }),
    },
    maps: {
      autocompleteCities: async (q: string) => CITIES.filter((c) => c.name.toLowerCase().includes(q.toLowerCase())),
      topAttractions: async () => PLACES,
      findPlace: async (query: string) =>
        [...HOTELS, ...PLACES].find((p) => query.startsWith(p.name)) ?? null,
      route: async (_f: unknown, _t: unknown, mode: string) => ({
        mode,
        seconds: 900,
        meters: 4000,
        steps: mode === 'TRANSIT' ? [{ mode: 'TRANSIT', line: '20', vehicle: 'Bus', from: 'Centro', to: 'Destino', seconds: 900 }] : [],
      }),
    },
  },
  1_000_000,
  port,
).then((app) => console.log(`E2E backend listening on ${app.url}`));
