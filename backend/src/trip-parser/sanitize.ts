import { cleanText } from '../common/validation';
import type { ParsedTrip } from './trip-parser.schema';

const MAX_STOPS = 4;
const MAX_TRAVELERS = 9;
const MAX_NOTE = 300;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A real calendar date in YYYY-MM-DD form, else null ("2027-02-30" is not one). */
function realDate(value: string | null): string | null {
  if (!value || !DATE.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value ? null : value;
}

/**
 * The model's answer is never trusted as is: it only prefills a form the traveler reviews, and the
 * planner validates it again, but this keeps impossible values (a return before the departure,
 * eleven travelers, a negative budget) from ever reaching the form.
 */
export function sanitizeParsedTrip(raw: ParsedTrip, today: string): ParsedTrip {
  const seen = new Set<string>();
  const stops = raw.stops
    .map((s) => ({
      city: cleanText(s.city),
      nights: s.nights !== null && Number.isInteger(s.nights) && s.nights >= 1 ? s.nights : null,
    }))
    .filter((s): s is { city: string; nights: number | null } => {
      if (!s.city || seen.has(s.city.toLowerCase())) return false;
      seen.add(s.city.toLowerCase());
      return true;
    })
    .slice(0, MAX_STOPS);

  let departure = realDate(raw.departure);
  let returnDate = realDate(raw.returnDate);
  if (departure && departure < today) departure = returnDate = null; // a resolved "next May" that landed in the past
  if (departure && returnDate && returnDate <= departure) returnDate = null;
  if (!departure) returnDate = null;

  // With every city's nights given, they must add up to the trip; otherwise let the form split them evenly.
  const nightsKnown = stops.length > 0 && stops.every((s) => s.nights !== null);
  const total =
    departure && returnDate ? Math.round((Date.parse(returnDate) - Date.parse(departure)) / 86_400_000) : null;
  const sum = stops.reduce((acc, s) => acc + (s.nights ?? 0), 0);
  const nightsFit = !nightsKnown || total === null || sum === total;

  const travelers =
    raw.travelers !== null && Number.isInteger(raw.travelers) && raw.travelers >= 1 && raw.travelers <= MAX_TRAVELERS
      ? raw.travelers
      : null;
  const budget = raw.maxBudgetUsd !== null && Number.isFinite(raw.maxBudgetUsd) && raw.maxBudgetUsd > 0 ? Math.round(raw.maxBudgetUsd) : null;
  const note = raw.note?.trim().slice(0, MAX_NOTE) || null;

  return {
    scope: raw.scope,
    origin: cleanText(raw.origin) ?? null,
    stops: nightsFit ? stops : stops.map((s) => ({ ...s, nights: null })),
    departure,
    returnDate,
    travelers,
    maxBudgetUsd: budget,
    note,
  };
}
