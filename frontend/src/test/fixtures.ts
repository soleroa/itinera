import type { Accommodation, Flight, TripOption, TripRequest } from '../types';

export const flight: Flight = {
  airline: 'Aerolineas',
  totalPrice: 800,
  currency: 'USD',
  stops: 0,
  outboundDeparture: '2026-12-01T08:40:00-03:00',
  outboundArrival: '2026-12-01T10:55:00-03:00',
  link: 'https://example.com/flight',
};

export const stay: Accommodation = {
  name: 'Hotel Patagonia',
  type: 'hotel',
  rating: 4.5,
  totalPrice: 600,
  pricePerNight: 200,
  currency: 'USD',
  link: 'https://example.com/hotel',
};

export const trip: TripRequest = {
  scope: 'full',
  origin: 'Buenos Aires',
  destination: 'Bariloche',
  stops: [{ city: 'Bariloche', nights: 3 }],
  departure: '2026-12-01',
  returnDate: '2026-12-04',
  travelers: 2,
  maxBudget: 2500,
};

export const option: TripOption = {
  level: 'balanced',
  flight,
  accommodations: [stay],
  total: 1400,
};

export const UUID = '3f1c2a8e-9b1d-4c55-8a39-0f6d7b2e4a10';

/** A fetch stub answering from a list of [matcher, response] pairs, recording every call. */
export function stubFetch(routes: Array<[(url: string, init?: RequestInit) => boolean, () => Response]>) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fn = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    const hit = routes.find(([match]) => match(url, init));
    return hit ? hit[1]() : new Response('not found', { status: 404 });
  };
  return { fn, calls };
}

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
