import { BadRequestException } from '@nestjs/common';
import { asObject } from '../common/validation';
import type { SavedTripData } from './saved-trips.store';

/** A built itinerary is the bulky part; this keeps one row from becoming a dumping ground. */
export const MAX_SAVED_BYTES = 400_000;
const MAX_STOPS = 4;

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** The work done on each city: its places (null until loaded) and, once built, its itinerary. */
export function validatePlan(plan: unknown): unknown[] {
  if (!Array.isArray(plan) || plan.length < 1 || plan.length > MAX_STOPS) {
    throw new BadRequestException(`plan must have between 1 and ${MAX_STOPS} entries.`);
  }
  for (const stop of plan) {
    if (!isObject(stop)) throw new BadRequestException('Each plan entry must be an object.');
    const { places, itinerary } = stop;
    const placesOk = places === null || (Array.isArray(places) && places.every((p) => typeof p === 'string'));
    if (!placesOk || (itinerary !== null && !isObject(itinerary))) {
      throw new BadRequestException('Each plan entry needs places (a list of names or null) and itinerary (an object or null).');
    }
  }
  if (JSON.stringify(plan).length > MAX_SAVED_BYTES) {
    throw new BadRequestException('plan is too large.');
  }
  return plan;
}

/** Checks the shape of a trip to save; deeper content is whatever the client built from our own API. */
export function validateSavedTrip(input: unknown): SavedTripData {
  const body = asObject<SavedTripData>(input);
  const { trip, option } = body;
  if (!isObject(trip) || !Array.isArray(trip.stops) || trip.stops.length < 1 || trip.stops.length > MAX_STOPS) {
    throw new BadRequestException(`trip must be an object with between 1 and ${MAX_STOPS} stops.`);
  }
  if (typeof trip.departure !== 'string' || typeof trip.returnDate !== 'string') {
    throw new BadRequestException('trip needs departure and returnDate.');
  }
  if (!isObject(option) || !Array.isArray(option.accommodations) || typeof option.total !== 'number') {
    throw new BadRequestException('option must be an object with accommodations and a total.');
  }
  const plan = validatePlan(body.plan);
  if (JSON.stringify({ trip, option }).length > MAX_SAVED_BYTES) {
    throw new BadRequestException('trip is too large.');
  }
  return { trip, option, plan };
}
