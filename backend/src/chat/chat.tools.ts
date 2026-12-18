import { Injectable, Logger } from '@nestjs/common';
import { cleanText } from '../common/validation';
import { Flight, FlightsTool } from '../tools/flights.tool';
import { REGIONS } from './destinations';
import type { ToolDefinition } from './groq.client';

/** One city of a comparison: its cheapest round trip among the dates tried. */
export interface ComparisonRow {
  city: string;
  price: number;
  departure: string;
  returnDate: string;
  airline: string;
  stops: number;
  link: string;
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
      rows: ComparisonRow[];
      /** Cities whose search failed, so the traveler knows they were not compared. */
      failed: string[];
    };

export interface ToolContext {
  /** YYYY-MM-DD. */
  today: string;
  signal: AbortSignal;
  progress: (text: string) => void;
  /** Flight searches this message may still spend; shared by every tool call in it. */
  budget: { searches: number };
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
const MAX_CITIES = 15;
/** Day of the month every city is priced on first, and the extra days tried for the cheapest ones. */
const SWEEP_DAY = 15;
const REFINE_DAYS = [4, 10, 23];
const REFINE_CITIES = 3;
const SHOWN_FLIGHTS = 5;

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
          destination: { type: 'string', description: 'City, in English.' },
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
        'Finds the cheapest round trip among several cities. Give region or destinations, and month or departure. Takes about a minute.',
      parameters: {
        type: 'object',
        properties: {
          ...common,
          region: { type: 'string', enum: Object.keys(REGIONS) },
          destinations: {
            type: 'array',
            items: { type: 'string' },
            description: `Up to ${MAX_CITIES} cities, in English, when no region fits (e.g. a country's cities).`,
          },
          month: { type: 'string', description: 'YYYY-MM, when the dates are flexible.' },
          departure: { type: 'string', description: 'YYYY-MM-DD, when the date is fixed.' },
          nights: { type: 'integer', minimum: 1, maximum: 30 },
        },
        required: ['origin', 'travelers', 'nights'],
      },
    },
  },
];

/** The searches the chat can run. */
@Injectable()
export class ChatTools {
  private readonly logger = new Logger(ChatTools.name);

  constructor(private readonly flights: FlightsTool) {}

  run(name: string, args: Record<string, unknown>, context: ToolContext): Promise<ToolOutcome> {
    if (name === 'search_flights') return this.searchFlights(args, context);
    if (name === 'compare_destinations') return this.compare(args, context);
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
      card: { kind: 'flights', origin, destination, departure, returnDate, travelers, flights },
    };
  }

  /**
   * Every city on one date, then more dates for the cheapest few: a whole month for every city would
   * be hundreds of searches. Searches run one at a time, since Google Flights rejects bursts.
   */
  private async compare(args: Record<string, unknown>, context: ToolContext): Promise<ToolOutcome> {
    const origin = text(args.origin, 'origin');
    const travelers = whole(args.travelers, 'travelers', 9);
    const nights = whole(args.nights, 'nights', 30);
    const cities = candidates(args);
    const { sweep, refine } = departureDates(args, context.today);

    const best = new Map<string, ComparisonRow>();
    const failed = new Set<string>();
    const price = async (city: { city: string; airports: string }, departure: string, label: string) => {
      if (context.signal.aborted || context.budget.searches <= 0) return;
      context.progress(label);
      spend(context);
      const returnDate = addDays(departure, nights);
      try {
        const [cheapest] = await this.search(origin, city.airports, departure, returnDate, travelers);
        if (!cheapest) return;
        const known = best.get(city.city);
        if (known && known.price <= cheapest.totalPrice) return;
        best.set(city.city, {
          city: city.city,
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

    const rows = [...best.values()].sort((a, b) => a.price - b.price);
    const uncompared = [...failed].filter((city) => !best.has(city));
    if (rows.length === 0) {
      return { result: `No priced flights found to any of: ${cities.map((c) => c.city).join(', ')}.` };
    }
    return {
      result: JSON.stringify({
        travelers,
        nights,
        cheapestFirstUsdAllTravelers: rows.slice(0, 6).map((r) => ({ city: r.city, price: r.price, departure: r.departure })),
        datesTried: refine.length ? `${sweep} for all, plus ${refine.join(', ')} for the 3 cheapest` : sweep,
        notCompared: uncompared,
      }),
      card: { kind: 'comparison', origin, nights, travelers, rows, failed: uncompared },
    };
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

function candidates(args: Record<string, unknown>): Array<{ city: string; airports: string }> {
  const listed = Array.isArray(args.destinations)
    ? [...new Set(args.destinations.map(cleanText).filter((c): c is string => !!c))]
    : [];
  if (listed.length > 0) return listed.slice(0, MAX_CITIES).map((city) => ({ city, airports: city }));
  const region = typeof args.region === 'string' ? REGIONS[args.region] : undefined;
  if (!region) throw new ToolInputError(`Give destinations, or a region: ${Object.keys(REGIONS).join(', ')}.`);
  return region;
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
