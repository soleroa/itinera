import { BadRequestException, Injectable, Logger, UnprocessableEntityException } from '@nestjs/common';
import { asObject, cleanText } from '../common/validation';
import { AccommodationTool } from '../tools/accommodation.tool';
import { FlightsTool } from '../tools/flights.tool';
import { AirportResolver } from '../tools/airport-resolver';
import { qualifyCity } from '../tools/airports';
import {
  allCombinations,
  buildChoices,
  Choice,
  Combination,
  pickOptions,
} from './combinations';
import type { Accommodation } from '../tools/accommodation.tool';
import type { Flight } from '../tools/flights.tool';

/** One city of the trip and how many nights are spent there. */
export interface TripStop {
  city: string;
  nights: number;
}

/** What the traveler wants searched: only flights, only stays, or both (the full trip with its days). */
export type TripScope = 'flights' | 'stays' | 'full';
const SCOPES: TripScope[] = ['flights', 'stays', 'full'];

export interface TripRequest {
  /** Defaults to `full`. */
  scope: TripScope;
  /** Where the flight leaves from; not needed (empty) for stays only. */
  origin: string;
  /** First city of the trip (kept for single-city trips and as the headline). */
  destination: string;
  /** Cities in visiting order; the nights add up to the whole trip. Always at least one. */
  stops: TripStop[];
  /** Departure date, YYYY-MM-DD. */
  departure: string;
  /** Return date, YYYY-MM-DD. */
  returnDate: string;
  travelers: number;
  /** Total budget in USD; null if there is no cap. */
  maxBudget: number | null;
  /** "Anywhere in <country>": `destination` is a country and the cheapest flight picks the city. */
  anywhere?: boolean;
}

export interface Alternative {
  change: string;
  departure: string;
  returnDate: string;
  /** The nights per city of this variant. */
  stops: TripStop[];
  option: Combination;
}

export interface TripOptions {
  status: 'ok' | 'over_budget';
  /** Within budget when `ok`; the closest picks (all above the budget) when `over_budget`. */
  options: Combination[];
  /** Only when over budget: the cheapest combination and how much the budget falls short (USD). */
  cheapest?: Combination;
  shortfall?: number;
  /** Only when over budget: variants of dates/nights that do fit, with their cheapest option. */
  alternatives?: Alternative[];
  /** More flights to choose from, with one recommended. Mix and match with `stays`. */
  flights: Choice<Flight>[];
  /** Per stop of the trip, more stays to choose from, with one recommended each. */
  stays: Choice<Accommodation>[][];
  /** Why the recommended flight + stay were picked. */
  recommendationReason: string;
  /** What the budget does NOT cover. */
  notice: string;
  /** Only when the destination was left open: the city chosen and the flight price of each one compared. */
  anywhere?: { city: string; compared: Array<{ city: string; flightPrice: number }> };
}

/** Cap on extra searches (each costs one flights call and one hotels call). */
const MAX_ALTERNATIVE_ATTEMPTS = 3;
const CANDIDATES = 15;
const MAX_STOPS = 4;
const MAX_TRAVELERS = 9;
const MAX_TRIP_NIGHTS = 30;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const NOTICES: Record<TripScope, string> = {
  full: 'The budget was checked against flight + accommodation only. Food, tickets and local transport are not included.',
  flights:
    'The budget was checked against flights only. Accommodation, food, tickets and local transport are not included.',
  stays:
    'The budget was checked against accommodation only. Flights, food, tickets and local transport are not included.',
};

@Injectable()
export class TripPlannerService {
  private readonly logger = new Logger(TripPlannerService.name);

  constructor(
    private readonly flights: FlightsTool,
    private readonly accommodation: AccommodationTool,
    private readonly airports: AirportResolver,
  ) {}

  validate(input: Partial<TripRequest>): TripRequest {
    const body = asObject<TripRequest>(input);
    const { departure, returnDate, travelers, maxBudget } = body;
    const scope = body.scope ?? 'full';
    if (!SCOPES.includes(scope)) {
      throw new BadRequestException(`scope must be one of: ${SCOPES.join(', ')}.`);
    }
    // Stays only needs no origin: nothing flies.
    const origin = cleanText(body.origin);
    const rawStops = Array.isArray(body.stops) ? body.stops : [];
    const destination = cleanText(rawStops.length > 0 ? rawStops[0]?.city : body.destination);
    if (!destination || (scope !== 'stays' && !origin)) {
      throw new BadRequestException(
        scope === 'stays' ? 'destination is required.' : 'origin and destination are required.',
      );
    }
    if (
      !departure ||
      !returnDate ||
      !DATE.test(departure) ||
      !DATE.test(returnDate)
    ) {
      throw new BadRequestException('Dates must be in YYYY-MM-DD format.');
    }
    if (returnDate <= departure) {
      throw new BadRequestException('returnDate must be after departure.');
    }
    if (daysBetween(departure, returnDate) > MAX_TRIP_NIGHTS) {
      throw new BadRequestException(`A trip can last at most ${MAX_TRIP_NIGHTS} nights.`);
    }
    if (!Number.isInteger(travelers) || travelers! < 1 || travelers! > MAX_TRAVELERS) {
      throw new BadRequestException(`travelers must be an integer between 1 and ${MAX_TRAVELERS}.`);
    }
    if (
      maxBudget != null &&
      (typeof maxBudget !== 'number' || !Number.isFinite(maxBudget) || maxBudget <= 0)
    ) {
      throw new BadRequestException('maxBudget must be a positive number.');
    }
    const stops = this.validateStops(rawStops, destination, departure, returnDate);
    const anywhere = this.validateAnywhere(body.anywhere, scope, stops);
    return {
      scope,
      origin: origin ?? '',
      destination: stops[0].city,
      stops,
      departure,
      returnDate,
      travelers: travelers!,
      maxBudget: maxBudget ?? null,
      ...(anywhere ? { anywhere } : {}),
    };
  }

  /** An open destination needs flights to compare and a single stop (the country). */
  private validateAnywhere(raw: unknown, scope: TripScope, stops: TripStop[]): boolean {
    if (raw == null || raw === false) return false;
    if (raw !== true || scope === 'stays' || stops.length !== 1) {
      throw new BadRequestException('anywhere needs a flight search to a single country.');
    }
    return true;
  }

  /** Round-trip flight prices to the country's main airport cities, cheapest first. */
  private async cheapestCity(req: TripRequest) {
    const candidates = await this.airports.mainCities(req.destination);
    const cities = candidates.map((c) => c.city);
    // One at a time: Google Flights rejects bursts of parallel searches.
    const settled: PromiseSettledResult<{ city: string; flightPrice: number }>[] = [];
    for (const { city, airports } of candidates) {
      settled.push(
        ...(await Promise.allSettled([
          (async () => {
            const { flights } = await this.flights.execute({
              origin: req.origin,
              destination: airports.join('+'),
              departureDate: req.departure,
              returnDate: req.returnDate,
              passengers: req.travelers,
              maxResults: CANDIDATES,
            });
            const prices = flights.filter((f) => f.currency === 'USD').map((f) => f.totalPrice);
            if (prices.length === 0) throw new Error(`No priced flights to ${city}.`);
            return { city, flightPrice: Math.min(...prices) };
          })(),
        ])),
      );
    }
    const compared = settled
      .flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []))
      .sort((a, b) => a.flightPrice - b.flightPrice);
    settled.forEach((r, i) => {
      if (r.status === 'rejected') {
        this.logger.warn(`Anywhere: no flights to ${cities[i]}: ${r.reason instanceof Error ? r.reason.message : r.reason}`);
      }
    });
    if (compared.length === 0) {
      throw new UnprocessableEntityException(
        cities.length === 0
          ? `We couldn't find international airports in ${req.destination}. Pick a city instead.`
          : `We couldn't find priced flights to any of: ${cities.join(', ')}. Try other dates or pick a city.`,
      );
    }
    return compared;
  }

  /** A single city takes every night; several cities must split the trip's nights exactly. */
  private validateStops(
    raw: Array<Partial<TripStop>>,
    destination: string,
    departure: string,
    returnDate: string,
  ): TripStop[] {
    const total = daysBetween(departure, returnDate);
    if (raw.length === 0) return [{ city: destination.trim(), nights: total }];
    if (raw.length > MAX_STOPS) {
      throw new BadRequestException(`A trip can have at most ${MAX_STOPS} cities.`);
    }
    const stops = raw.map((stop) => {
      if (
        !cleanText(stop?.city) ||
        !Number.isInteger(stop.nights) ||
        stop.nights! < 1
      ) {
        throw new BadRequestException(
          'Each stop needs a city and a whole number of nights, at least 1.',
        );
      }
      return { city: cleanText(stop.city)!, nights: stop.nights! };
    });
    const nights = stops.reduce((sum, s) => sum + s.nights, 0);
    if (nights !== total) {
      throw new BadRequestException(
        `The nights per city (${nights}) must add up to the trip length (${total}).`,
      );
    }
    return stops;
  }

  /** Every flight, stays per city and combination (in USD) for a request; combinations cheapest first. */
  private async candidates(req: TripRequest) {
    const last = req.stops[req.stops.length - 1];
    const dates = stopDates(req);
    const wantFlights = req.scope !== 'stays';
    const wantStays = req.scope !== 'flights';
    const [flights, ...stays] = await Promise.all([
      !wantFlights
        ? Promise.resolve(null)
        : this.flights.execute({
        origin: req.origin,
        destination: req.stops[0].city,
        departureDate: req.departure,
        returnDate: req.returnDate,
        // Several cities: fly into the first, out of the last (open-jaw).
        returnFrom: req.stops.length > 1 ? last.city : undefined,
        passengers: req.travelers,
        maxResults: CANDIDATES,
      }),
      ...(wantStays ? dates : []).map((d) =>
        this.accommodation.execute({
          city: d.city,
          checkIn: d.checkIn,
          checkOut: d.checkOut,
          guests: req.travelers,
          maxResults: CANDIDATES,
        }),
      ),
    ]);

    // All math is done in USD, which is what the APIs return; it is checked here in code.
    const usd = (m: { currency: string }) => m.currency === 'USD';
    // Null means flights were not asked for (stays only).
    const usdFlights = flights ? flights.flights.filter(usd) : null;
    const usdStays = stays.map((s) => s.accommodations.filter(usd));
    return {
      flights: usdFlights,
      stays: usdStays,
      pairs: allCombinations(usdFlights, usdStays),
    };
  }

  async options(request: TripRequest): Promise<TripOptions> {
    if (request.anywhere) {
      const compared = await this.cheapestCity(request);
      // With its country when another city shares the name, so the same one is searched again.
      const city = qualifyCity(compared[0].city, request.destination);
      const { anywhere: _open, ...rest } = request;
      const result = await this.options({
        ...rest,
        destination: city,
        stops: [{ city, nights: request.stops[0].nights }],
      });
      return { ...result, anywhere: { city, compared } };
    }
    const req = request;
    const { flights, stays, pairs: candidates } = await this.candidates(req);
    const choices = buildChoices(flights, stays, req.maxBudget);
    if (!choices) {
      throw new Error(
        req.scope === 'flights'
          ? 'No flights with prices found.'
          : req.scope === 'stays'
            ? 'No accommodation with prices found.'
            : 'No flights and accommodations with prices to combine.',
      );
    }

    const options = pickOptions(candidates, req.maxBudget);
    if (options.length > 0) {
      return { status: 'ok', options, ...choices, notice: NOTICES[req.scope] };
    }

    const cheapest: Combination = { level: 'cheapest', ...candidates[0] };
    return {
      ...choices,
      status: 'over_budget',
      // Still shown so the user can choose anyway; each one exceeds the budget.
      options: pickOptions(candidates, null),
      cheapest,
      shortfall: cheapest.total - req.maxBudget!,
      alternatives: await this.alternatives(req, req.maxBudget!),
      notice: NOTICES[req.scope],
    };
  }

  /**
   * Tries, within a search cap, fewer nights and one week later; returns only the
   * variants whose cheapest combination fits the budget.
   */
  private async alternatives(
    req: TripRequest,
    maxBudget: number,
  ): Promise<Alternative[]> {
    const nights = daysBetween(req.departure, req.returnDate);
    const today = new Date().toISOString().slice(0, 10);
    const last = req.stops[req.stops.length - 1];
    const fewer = (n: number) => ({
      change: n === 1 ? 'One night fewer' : 'Two nights fewer',
      departure: req.departure,
      returnDate: addDays(req.returnDate, -n),
      // The nights are taken off the last city.
      stops: [...req.stops.slice(0, -1), { ...last, nights: last.nights - n }],
    });
    const variants: Array<Omit<Alternative, 'option'>> = [];
    // Several cities cost more searches (one stay search per city), so only the date shift is tried.
    if (req.stops.length === 1) {
      if (nights >= 2) variants.push(fewer(1));
      if (nights >= 3) variants.push(fewer(2));
    }
    variants.push({
      change: 'Travel one week later',
      departure: addDays(req.departure, 7),
      returnDate: addDays(req.returnDate, 7),
      stops: req.stops,
    });

    const attempts = variants
      .filter((v) => v.departure > today)
      .slice(0, MAX_ALTERNATIVE_ATTEMPTS);
    const results = await Promise.all(
      attempts.map(async (v): Promise<Alternative | null> => {
        try {
          const { pairs } = await this.candidates({ ...req, ...v });
          const [best] = pickOptions(pairs, maxBudget);
          return best ? { ...v, option: best } : null;
        } catch (error) {
          this.logger.warn(
            `Alternative "${v.change}" failed: ${error instanceof Error ? error.message : error}`,
          );
          return null;
        }
      }),
    );
    return results.filter((a): a is Alternative => a !== null);
  }
}

/** Check-in and check-out of every stop, in order, from the departure date and the nights per city. */
export function stopDates(
  req: Pick<TripRequest, 'departure' | 'stops'>,
): Array<{ city: string; checkIn: string; checkOut: string }> {
  let checkIn = req.departure;
  return req.stops.map((stop) => {
    const checkOut = addDays(checkIn, stop.nights);
    const dates = { city: stop.city, checkIn, checkOut };
    checkIn = checkOut;
    return dates;
  });
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
