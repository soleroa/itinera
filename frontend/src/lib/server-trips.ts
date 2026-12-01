import type { Itinerary, TripOption, TripRequest } from '../types';

const BASE_URL = `${import.meta.env.VITE_TRIPS_BASE_URL ?? '/trips'}/saved`;

/** What the server stores for a trip. */
export interface RemoteTripData {
  trip: TripRequest;
  option: TripOption;
  plan: Array<{ places: string[] | null; itinerary: Itinerary | null }>;
}

/** How a trip is found on the server (`id`, public: it is the share link) and changed (`editKey`, secret). */
export interface RemoteRef {
  id: string;
  editKey: string;
}

/** The server has no database configured, or is rate limiting us: stop trying for this session. */
export class ServerSavingUnavailable extends Error {}

async function request(path: string, init: RequestInit = {}): Promise<Response> {
  const res = await fetch(`${BASE_URL}${path}`, init);
  if (res.status === 503 || res.status === 429) throw new ServerSavingUnavailable(String(res.status));
  return res;
}

const json = { 'Content-Type': 'application/json' };

export async function createRemoteTrip(data: RemoteTripData): Promise<RemoteRef> {
  const res = await request('', { method: 'POST', headers: json, body: JSON.stringify(data) });
  if (!res.ok) throw new Error(`The server responded ${res.status}`);
  return (await res.json()) as RemoteRef;
}

/** A trip someone shared; null when the link is wrong or the trip was deleted. */
export async function fetchSharedTrip(id: string): Promise<RemoteTripData | null> {
  const res = await request(`/${encodeURIComponent(id)}`);
  if (res.status === 404 || res.status === 400) return null;
  if (!res.ok) throw new Error(`The server responded ${res.status}`);
  return (await res.json()) as RemoteTripData;
}

export async function updateRemotePlan(ref: RemoteRef, plan: RemoteTripData['plan']): Promise<void> {
  const res = await request(`/${ref.id}`, {
    method: 'PUT',
    headers: { ...json, 'X-Edit-Key': ref.editKey },
    body: JSON.stringify({ plan }),
  });
  if (!res.ok && res.status !== 404) throw new Error(`The server responded ${res.status}`);
}

export async function deleteRemoteTrip(ref: RemoteRef): Promise<void> {
  await request(`/${ref.id}`, { method: 'DELETE', headers: { 'X-Edit-Key': ref.editKey } });
}

/** The link that opens a trip read-only for whoever receives it. */
export function shareUrl(id: string): string {
  return `${window.location.origin}/?t=${id}`;
}

/** The trip id in the address bar, if the page was opened from a share link. */
export function sharedIdFromLocation(): string | null {
  const id = new URLSearchParams(window.location.search).get('t');
  return id && /^[0-9a-f-]{36}$/i.test(id) ? id : null;
}
