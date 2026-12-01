import { analyticsHeaders } from './analytics';
import type { Itinerary, Place, Transfer } from '../types';

const BASE_URL = import.meta.env.VITE_TRIPS_BASE_URL ?? '/trips';

export class ItineraryError extends Error {}

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${BASE_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...analyticsHeaders() },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    let detail = '';
    try {
      detail = ((await res.json()) as { message?: string }).message ?? '';
    } catch {
      // no JSON body
    }
    throw new ItineraryError(detail || `The backend responded ${res.status}`);
  }
  return (await res.json()) as T;
}

/** What a traveler can ask recommendations for; the ids are the ones the backend accepts. */
export const INTERESTS = [
  { id: 'beaches', label: 'Beaches' },
  { id: 'museums', label: 'Museums' },
  { id: 'history', label: 'History' },
  { id: 'nature', label: 'Nature' },
  { id: 'food', label: 'Food' },
  { id: 'nightlife', label: 'Nightlife' },
] as const;

export type InterestId = (typeof INTERESTS)[number]['id'];

/** The destination's top-rated places by Google Places (best first), or the best of one interest. */
export async function suggestPlaces(destination: string, count = 20, interest?: InterestId): Promise<Place[]> {
  const data = await post<{ places: Place[] }>('/places/suggest', { destination, count, interest });
  return data.places;
}

/** How to get from one city of a multi-city trip to the next (train/bus, else driving). */
export function fetchTransfer(from: string, to: string): Promise<Transfer> {
  return post<Transfer>('/transfer', { from, to });
}

export function buildItinerary(request: {
  destination: string;
  hotel: string;
  days: number;
  places: string[];
}): Promise<Itinerary> {
  return post<Itinerary>('/itinerary', request);
}
