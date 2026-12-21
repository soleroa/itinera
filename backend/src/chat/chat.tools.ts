import { Injectable, Logger } from '@nestjs/common';
import { cleanText } from '../common/validation';
import { Accommodation, AccommodationTool } from '../tools/accommodation.tool';
import { Flight, FlightsTool } from '../tools/flights.tool';
import { Destination, destinationsFor, findDestination, Kind, KINDS, REGIONS } from './destinations';
import { holidayTrip } from './holidays';
import type { ToolDefinition } from './groq.client';

/** One city of a comparison: its cheapest round trip among the dates tried. */
export interface ComparisonRow {
  city: string;
  /** The city with its country, as the planner should receive it: a bare name can mean another one. */
  place: string;
  price: number;
  departure: string;
  returnDate: string;
  airline: string;
  stops: number;
  link: string;
  /** Only when stays were searched: the one picked, and flight + stay. */
  stay?: { name: string; rating?: number; price: number; link: string };
  total?: number;
}

/**
 * What the traveler sees of a search. Built from the search results by code, so no price on screen
 * ever went through the model.
 */
export type ChatCard =
  | {
      kind: 'flights';
      origin: string;
      destination: string;
      /** The destination with its country, for the planner. */
      place: string;
      departure: string;
      returnDate: string;
      travelers: number;
      flights: Flight[];
    }
  | {
      kind: 'comparison';
      origin: string;
      nights: number;
      travelers: number;
      /** Total for everyone, in USD. */
      maxBudget?: number;
      rows: ComparisonRow[];
      /** Cities whose search failed, so the traveler knows they were not compared. */
      failed: string[];
    }
  | {
      kind: 'stays';
      /** The city with its country. */
      place: string;
      checkIn: string;
      checkOut: string;
      travelers: number;
      /** What the traveler asked for ("Hotel Faena", "Palermo"), if anything. */
      query?: string;
      /** True when these are properties whose name matches the query; false when they are only the closest results. */
      matched: boolean;
      stays: Accommodation[];
    };

export interface ToolContext {
  /** YYYY-MM-DD. */
  today: string;
  /** Everything the traveler typed, to check what the model claims they asked for. */
  said: string;
  signal: AbortSignal;
  progress: (text: string) => void;
  /** Flight and hotel searches this message may still spend; shared by every tool call in it. */
  budget: { searches: number; stays: number };
}

export interface ToolOutcome {
  /** Compact text for the model. */
  result: string;
  card?: ChatCard;
}

/** A problem with the request that the model can fix or ask the traveler about. */
export class ToolInputError extends Error {}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const MAX_CITIES = 18;
/** Day of the month every city is priced on first, and the extra days tried for the cheapest ones. */
const SWEEP_DAY = 15;
const REFINE_DAYS = [4, 10, 23];
const REFINE_CITIES = 3;
const SHOWN_FLIGHTS = 5;
const DEFAULT_NIGHTS = 7;
const SAID_A_HOLIDAY = /feriado|finde|fin de semana|holiday|weekend|navidad|año nuevo|\b\d{1,2} de [a-z]+/i;
const SAID_SOUTH_AMERICA = /sud ?am|south am|am[eé]rica|bra[sz]il|chile|uruguay/i;
const SAID_A_LENGTH = /noche|d[ií]as?\b|semana|finde|fin de|night|days?\b|week/i;
/** Cities that also get a hotel search (each one spends SerpApi quota). */
const STAY_CITIES = 4;
const GOOD_RATING = 4;
const SHOWN_STAYS = 5;
const MAX_STAY_NIGHTS = 30;

const common = {
  origin: { type: 'string', description: 'City the traveler flies from, in English.' },
  travelers: { type: 'integer', minimum: 1, maximum: 9 },
};

export const TOOL_DEFINITIONS: ToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'search_flights',
      description: 'Real round-trip flights to one destination on exact dates.',
      parameters: {
        type: 'object',
        properties: {
          ...common,
          destination: { type: 'string', description: 'City and country in English, e.g. "Madrid, Spain".' },
          departure: { type: 'string', description: 'YYYY-MM-DD' },
          return_date: { type: 'string', description: 'YYYY-MM-DD' },
        },
        required: ['origin', 'destination', 'departure', 'return_date', 'travelers'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'compare_destinations',
      description:
        'Finds the cheapest round trip among several cities, optionally adding a hotel to the cheapest ones. Give region or destinations, and month or departure. Takes about a minute.',
      parameters: {
        type: 'object',
        properties: {
          ...common,
          region: { type: ['string', 'null'], enum: [...REGIONS, null] },
          kind: {
            type: ['string', 'null'],
            enum: [...KINDS, null],
            description: 'A kind of trip ("a beach", "snow"): only places in season are compared. Region is then optional.',
          },
          destinations: {
            type: ['array', 'null'],
            items: { type: 'string' },
            description: `Up to ${MAX_CITIES} cities as "City, Country" in English, when no region fits (e.g. a country's cities).`,
          },
          month: { type: ['string', 'null'], description: 'YYYY-MM, when the dates are flexible.' },
          departure: { type: ['string', 'null'], description: 'YYYY-MM-DD, when the date is fixed.' },
          holiday: {
            type: ['string', 'null'],
            description: 'YYYY-MM-DD of a holiday the trip must include. The dates are then chosen for you: omit month, departure and nights.',
          },
          nights: { type: ['integer', 'null'], minimum: 1, maximum: 30, description: 'Only if the traveler said a length; 7 otherwise.' },
          include_stays: { type: ['boolean', 'null'], description: 'Also price a hotel for the cities with the cheapest flights.' },
          max_budget_usd: { type: ['number', 'null'], description: 'Total budget for everyone. Implies include_stays.' },
        },
        required: ['origin', 'travelers'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search_stays',
      description:
        'Real hotel and rental prices in one city for exact dates. Use it when the traveler asks for a place to stay that was not shown: a hotel by name, a neighborhood or a kind of place.',
      parameters: {
        type: 'object',
        properties: {
          city: { type: 'string', description: 'City and country in English, e.g. "Lisbon, Portugal".' },
          check_in: { type: 'string', description: 'YYYY-MM-DD' },
          check_out: { type: 'string', description: 'YYYY-MM-DD' },
          travelers: { type: 'integer', minimum: 1, maximum: 9 },
          query: {
            type: ['string', 'null'],
            description: 'What the traveler asked for, as they said it: a hotel name, a neighborhood, "hostel", "apartment".',
          },
        },
        required: ['city', 'check_in', 'check_out', 'travelers'],
      },
    },
  },
];

/** The searches the chat can run. */
@Injectable()
export class ChatTools {
  private readonly logger = new Logger(ChatTools.name);

  constructor(
    private readonly flights: FlightsTool,
    private readonly accommodation: AccommodationTool,
  ) {}

  run(name: string, args: Record<string, unknown>, context: ToolContext): Promise<ToolOutcome> {
    if (name === 'search_flights') return this.searchFlights(args, context);
    if (name === 'compare_destinations') return this.compare(args, context);
    if (name === 'search_stays') return this.searchStays(args, context);
    throw new ToolInputError(`There is no tool called ${name}.`);
  }

  private async searchFlights(args: Record<string, unknown>, context: ToolContext): Promise<ToolOutcome> {
    const origin = text(args.origin, 'origin');
    const destination = text(args.destination, 'destination');
    const departure = futureDate(args.departure, 'departure', context.today);
    const returnDate = futureDate(args.return_date, 'return_date', context.today);
    if (returnDate <= departure) throw new ToolInputError('return_date must be after departure.');
    const travelers = whole(args.travelers, 'travelers', 9);

    context.progress(`Searching flights from ${origin} to ${destination}…`);
    spend(context);
    const found = await this.search(origin, destination, departure, returnDate, travelers);
    if (found.length === 0) return { result: `No flights found from ${origin} to ${destination} on those dates.` };

    const flights = found.slice(0, SHOWN_FLIGHTS);
    return {
      result: JSON.stringify({
        destination,
        departure,
        returnDate,
        travelers,
        priceUsdAllTravelers: flights.map((f) => ({ price: f.totalPrice, airline: f.airline, stops: f.stops })),
      }),
      card: {
        kind: 'flights',
        origin,
        destination,
        place: findDestination(destination)?.stayCity ?? destination,
        departure,
        returnDate,
        travelers,
        flights,
      },
    };
  }

  /**
   * A place to stay the traveler asked for by name, neighborhood or kind, which the comparison did not
   * show. The prices are the search's own; when nothing carries the name, the closest results are shown
   * as such instead of pretending the property exists.
   */
  private async searchStays(args: Record<string, unknown>, context: ToolContext): Promise<ToolOutcome> {
    const city = text(args.city, 'city');
    const checkIn = futureDate(args.check_in, 'check_in', context.today);
    const checkOut = futureDate(args.check_out, 'check_out', context.today);
    const nights = Math.round((Date.parse(checkOut) - Date.parse(checkIn)) / 86_400_000);
    if (nights < 1 || nights > MAX_STAY_NIGHTS) {
      throw new ToolInputError(`check_out must be 1 to ${MAX_STAY_NIGHTS} nights after check_in.`);
    }
    const travelers = whole(args.travelers, 'travelers', 9);
    const query = cleanText(args.query) || undefined;
    if (context.budget.stays <= 0) throw new ToolInputError('The hotel search limit for this message is used up.');
    context.budget.stays--;

    const place = findDestination(city)?.stayCity ?? city;
    context.progress(`Looking for ${query ?? 'stays'} in ${place}…`);
    const { accommodations } = await this.accommodation.execute({
      city: query ? `${query}, ${place}` : place,
      checkIn,
      checkOut,
      guests: travelers,
      maxResults: 30,
    });
    const priced = accommodations.filter((s) => s.currency === 'USD');
    const named = query ? priced.filter((s) => nameMatches(s.name, query)) : [];
    const matched = named.length > 0;
    const stays = (matched ? named : priced).slice(0, SHOWN_STAYS);
    if (stays.length === 0) {
      return { result: `No stays with prices found in ${place} for those dates${query ? ` and "${query}"` : ''}.` };
    }
    return {
      result: JSON.stringify({
        place,
        checkIn,
        checkOut,
        nights,
        travelers,
        query,
        ...(query ? { foundByName: matched } : {}),
        staysUsdTotalForStay: stays.map((s) => ({ name: s.name, total: s.totalPrice, perNight: s.pricePerNight, rating: s.rating })),
      }),
      card: { kind: 'stays', place, checkIn, checkOut, travelers, ...(query ? { query } : {}), matched, stays },
    };
  }

  /**
   * Every city on one date, then more dates for the cheapest few: a whole month for every city would
   * be hundreds of searches. Searches run one at a time, since Google Flights rejects bursts.
   */
  private async compare(args: Record<string, unknown>, context: ToolContext): Promise<ToolOutcome> {
    const origin = text(args.origin, 'origin');
    const travelers = whole(args.travelers, 'travelers', 9);
    const claimed = args.holiday ? futureDate(args.holiday, 'holiday', context.today) : undefined;
    // "In January" is not the New Year holiday, though the model likes to read it so.
    const holiday = claimed && SAID_A_HOLIDAY.test(context.said) ? claimed : undefined;
    const when = claimed && !holiday && !args.departure && !args.month ? { ...args, month: claimed.slice(0, 7) } : args;
    const around = holiday ? holidayTrip(holiday) : undefined;
    const nights = around
      ? Math.round((Date.parse(around.returnDate) - Date.parse(around.departure)) / 86_400_000)
      : // A length the traveler never gave is the model's invention: it likes 3 nights.
        whole((SAID_A_LENGTH.test(context.said) ? args.nights : undefined) ?? DEFAULT_NIGHTS, 'nights', 30);
    const maxBudget = args.max_budget_usd == null ? undefined : Number(args.max_budget_usd);
    if (maxBudget !== undefined && !(maxBudget > 0)) throw new ToolInputError('max_budget_usd must be a positive number.');
    const wantStays = args.include_stays === true || maxBudget !== undefined;
    const { sweep, refine } = departureDates(around ? { departure: around.departure } : when, context.today);
    const cities = candidates(args, origin, Number(sweep.slice(5, 7)), context.said);

    const best = new Map<string, ComparisonRow>();
    const failed = new Set<string>();
    const price = async (city: Destination, departure: string, label: string) => {
      if (context.signal.aborted || context.budget.searches <= 0) return;
      context.progress(label);
      spend(context);
      const returnDate = addDays(departure, nights);
      try {
        // Google Flights now and then serves a page with no data: one more try usually gets it.
        const attempt = () => this.search(origin, city.airports, departure, returnDate, travelers);
        const [cheapest] = await attempt().catch(attempt);
        if (!cheapest) return;
        const known = best.get(city.city);
        if (known && known.price <= cheapest.totalPrice) return;
        failed.delete(city.city);
        best.set(city.city, {
          city: city.city,
          place: city.stayCity,
          price: cheapest.totalPrice,
          departure,
          returnDate,
          airline: cheapest.airline,
          stops: cheapest.stops,
          link: cheapest.link,
        });
      } catch (error) {
        this.logger.warn(`${city.city} on ${departure}: ${error instanceof Error ? error.message : error}`);
        failed.add(city.city);
      }
    };

    for (const [i, city] of cities.entries()) {
      await price(city, sweep, `Comparing ${city.city} (${i + 1} of ${cities.length})…`);
    }
    const cheapest = [...best.values()].sort((a, b) => a.price - b.price).slice(0, REFINE_CITIES);
    for (const row of cheapest) {
      const city = cities.find((c) => c.city === row.city)!;
      for (const departure of refine) {
        await price(city, departure, `Trying other dates for ${city.city}…`);
      }
    }

    let rows = [...best.values()].sort((a, b) => a.price - b.price);
    if (wantStays && rows.length > 0) {
      rows = await this.addStays(rows.slice(0, STAY_CITIES), cities, travelers, context);
      if (rows.length === 0) {
        return { result: 'Flights were found, but no hotel prices. Tell the traveler to try again later.' };
      }
    }
    const uncompared = [...failed].filter((city) => !best.has(city));
    if (rows.length === 0) {
      return { result: `No priced flights found to any of: ${cities.map((c) => c.city).join(', ')}.` };
    }
    return {
      result: JSON.stringify({
        travelers,
        nights,
        maxBudget,
        cheapestFirstUsdAllTravelers: rows.slice(0, 6).map((r) => ({
          city: r.city,
          flights: r.price,
          departure: r.departure,
          returnDate: r.returnDate,
          ...(r.stay ? { hotel: r.stay.price, total: r.total } : {}),
        })),
        datesTried: refine.length ? `${sweep} for all, plus ${refine.join(', ')} for the 3 cheapest` : sweep,
        notCompared: uncompared,
      }),
      card: { kind: 'comparison', origin, nights, travelers, maxBudget, rows, failed: uncompared },
    };
  }

  /** A hotel for each city's dates; returns the rows that got one, cheapest total first. */
  private async addStays(
    rows: ComparisonRow[],
    cities: Destination[],
    travelers: number,
    context: ToolContext,
  ): Promise<ComparisonRow[]> {
    context.progress(`Looking for hotels in ${rows.map((r) => r.city).join(', ')}…`);
    const priced = await Promise.all(
      rows.map(async (row): Promise<ComparisonRow | null> => {
        const city = cities.find((c) => c.city === row.city)!;
        try {
          const { accommodations } = await this.accommodation.execute({
            city: city.stayCity,
            checkIn: row.departure,
            checkOut: row.returnDate,
            guests: travelers,
            maxResults: 30,
          });
          const stay = pickStay(accommodations);
          if (!stay) return null;
          const { name, rating, totalPrice, link } = stay;
          return { ...row, stay: { name, rating, price: totalPrice, link }, total: row.price + totalPrice };
        } catch (error) {
          this.logger.warn(`Hotels in ${row.city}: ${error instanceof Error ? error.message : error}`);
          return null;
        }
      }),
    );
    return priced.filter((r): r is ComparisonRow => r !== null).sort((a, b) => a.total! - b.total!);
  }

  /** USD flights only, cheapest first. */
  private async search(
    origin: string,
    destination: string,
    departureDate: string,
    returnDate: string,
    passengers: number,
  ): Promise<Flight[]> {
    const { flights } = await this.flights.execute({
      origin,
      destination,
      departureDate,
      returnDate,
      passengers,
      maxResults: 15,
    });
    return flights.filter((f) => f.currency === 'USD').sort((a, b) => a.totalPrice - b.totalPrice);
  }
}

/** The cheapest well-rated stay (the list comes cheapest first), or the cheapest there is. */
function pickStay(stays: Accommodation[]): Accommodation | undefined {
  const usd = stays.filter((s) => s.currency === 'USD').sort((a, b) => a.totalPrice - b.totalPrice);
  return usd.find((s) => (s.rating ?? 0) >= GOOD_RATING) ?? usd[0];
}

/** Words that say what a property is, not which one: "Hotel Faena" is listed as "Faena Buenos Aires". */
const GENERIC_WORDS = new Set(['hotel', 'hostel', 'the', 'el', 'la', 'los', 'las', 'de', 'del', 'resort', 'apartments', 'apartment', 'inn', 'suites']);

/** Whether a property's name carries every distinctive word of what the traveler typed, ignoring accents and case. */
function nameMatches(name: string, query: string): boolean {
  const words = (value: string) =>
    value
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean);
  const have = new Set(words(name));
  const wanted = words(query).filter((word) => !GENERIC_WORDS.has(word));
  return wanted.length > 0 && wanted.every((word) => have.has(word));
}

function spend(context: ToolContext): void {
  if (context.budget.searches <= 0) throw new ToolInputError('The search limit for this message is used up.');
  context.budget.searches--;
}

function text(value: unknown, field: string): string {
  const clean = cleanText(value);
  if (!clean) throw new ToolInputError(`${field} is required: ask the traveler.`);
  return clean;
}

function whole(value: unknown, field: string, max: number): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > max) {
    throw new ToolInputError(`${field} must be a whole number from 1 to ${max}: ask the traveler.`);
  }
  return n;
}

function futureDate(value: unknown, field: string, today: string): string {
  if (typeof value !== 'string' || !DATE.test(value) || Number.isNaN(Date.parse(value))) {
    throw new ToolInputError(`${field} must be a date as YYYY-MM-DD.`);
  }
  if (value <= today) throw new ToolInputError(`${field} must be after today (${today}).`);
  return value;
}

function candidates(args: Record<string, unknown>, origin: string, month: number, said: string): Destination[] {
  const listed = Array.isArray(args.destinations)
    ? [...new Set(args.destinations.map(cleanText).filter((c): c is string => !!c))]
    : [];
  if (listed.length > 0) {
    return listed
      .slice(0, MAX_CITIES)
      .map((city) => findDestination(city) ?? { city, airports: city, stayCity: city, kinds: {} });
  }
  const kind = KINDS.find((k) => k === args.kind) as Kind | undefined;
  let region = typeof args.region === 'string' && REGIONS.includes(args.region) ? args.region : undefined;
  // The model tends to narrow a trip to Argentina on its own, leaving little to compare.
  if (!/argentin/i.test(said)) {
    if (kind && (region === 'argentina' || region === 'short_haul')) region = undefined;
    else if (region === 'argentina') region = 'short_haul';
  }
  if (kind && region === 'south_america' && !SAID_SOUTH_AMERICA.test(said)) region = undefined;
  if (!region && !kind) throw new ToolInputError(`Give destinations, a kind, or a region: ${REGIONS.join(', ')}.`);
  const found = destinationsFor(region, kind, month).filter((d) => d.city.toLowerCase() !== origin.toLowerCase());
  if (found.length === 0) {
    throw new ToolInputError(
      `No ${kind} destination ${region ? `in ${region} ` : ''}is in season in month ${month}. Try another region or month, and tell the traveler why.`,
    );
  }
  return found.slice(0, MAX_CITIES);
}

/** A fixed date is used as is; for a month, one day for every city and more for the cheapest. */
function departureDates(args: Record<string, unknown>, today: string): { sweep: string; refine: string[] } {
  if (args.departure) return { sweep: futureDate(args.departure, 'departure', today), refine: [] };
  if (typeof args.month !== 'string' || !MONTH.test(args.month)) {
    throw new ToolInputError('Give month (YYYY-MM) or departure (YYYY-MM-DD): ask the traveler.');
  }
  const days = [SWEEP_DAY, ...REFINE_DAYS]
    .map((day) => `${args.month}-${String(day).padStart(2, '0')}`)
    .filter((date) => date > today);
  if (days.length === 0) throw new ToolInputError(`${args.month} has no dates left to search after ${today}.`);
  return { sweep: days[0], refine: days.slice(1) };
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
