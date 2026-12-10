import { analyticsHeaders } from './analytics';
import type { ParsedTrip } from '../types';

const BASE_URL = import.meta.env.VITE_TRIPS_BASE_URL ?? '/trips';

export class ParseError extends Error {}

/** Whether the server can read a trip described in words. Anything that goes wrong means "no". */
export async function parsingAvailable(): Promise<boolean> {
  try {
    const res = await fetch(`${BASE_URL}/parse`);
    return res.ok && ((await res.json()) as { enabled?: boolean }).enabled === true;
  } catch {
    return false;
  }
}

export async function parseTrip(text: string): Promise<ParsedTrip> {
  let res: Response;
  try {
    res = await fetch(`${BASE_URL}/parse`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...analyticsHeaders() },
      body: JSON.stringify({ text }),
    });
  } catch {
    throw new ParseError('Could not reach the backend.');
  }
  if (!res.ok) {
    let detail = '';
    try {
      detail = ((await res.json()) as { message?: string }).message ?? '';
    } catch {
      // no JSON body
    }
    throw new ParseError(res.status === 429 ? 'Too many tries: wait a minute and try again.' : detail || `The backend responded ${res.status}`);
  }
  return ((await res.json()) as { trip: ParsedTrip }).trip;
}
