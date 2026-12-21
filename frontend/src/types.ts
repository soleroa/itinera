/** One city of the trip and the nights spent there. */
export interface TripStop {
  city: string;
  nights: number;
}

/** What the traveler wants: only flights, only stays, or the full trip with its days. */
export type TripScope = 'flights' | 'stays' | 'full';

export interface TripRequest {
  scope: TripScope;
  /** First city (the headline); the full route is in `stops`. */
  destination: string;
  /** Cities in visiting order; the nights add up to the whole trip. At least one. */
  stops: TripStop[];
  origin: string;
  /** Departure date, YYYY-MM-DD. */
  departure: string;
  /** Return date, YYYY-MM-DD. */
  returnDate: string;
  travelers: number;
  /** Total budget in USD; null if the user did not set one. */
  maxBudget: number | null;
  /** "Anywhere in <country>": `destination` is a country and the cheapest flight picks the city. */
  anywhere?: boolean;
}

/** One way back, when the return is searched and picked apart from the outbound. */
export interface ReturnFlight {
  airline: string;
  /** What this leg alone costs, in USD. */
  price: number;
  stops: number;
  departure: string;
  arrival: string;
}

export interface Flight {
  airline: string;
  totalPrice: number;
  currency: string;
  stops: number;
  outboundDeparture: string;
  outboundArrival: string;
  link: string;
  /**
   * Several cities (fly into one, out of another): the outbound alone, the return picked and the
   * other returns on offer, cheapest first. `totalPrice` is `outboundPrice` plus the picked return.
   */
  outboundPrice?: number;
  returnFlight?: ReturnFlight;
  returns?: ReturnFlight[];
}

export interface Accommodation {
  name: string;
  type: 'hotel' | 'rental';
  category?: string;
  rating?: number;
  totalPrice: number;
  pricePerNight: number;
  currency: string;
  link: string;
}

export type OptionLevel = 'cheapest' | 'balanced' | 'best' | 'custom';

/** A flight or stay offered for choosing; `recommended` marks our pick. */
export type Choice<T> = T & { recommended: boolean };

export interface TripOption {
  level: OptionLevel;
  /** Null when the trip is stays only. */
  flight: Flight | null;
  /** One stay per stop of the trip, in order; empty when flights only. */
  accommodations: Accommodation[];
  /** Flight + every stay, in USD. */
  total: number;
}

export interface Alternative {
  change: string;
  departure: string;
  returnDate: string;
  stops: TripStop[];
  option: TripOption;
}

export interface TripOptionsResponse {
  status: 'ok' | 'over_budget';
  options: TripOption[];
  cheapest?: TripOption;
  shortfall?: number;
  alternatives?: Alternative[];
  flights: Choice<Flight>[];
  /** Per stop, the stays to choose from. */
  stays: Choice<Accommodation>[][];
  recommendationReason: string;
  notice: string;
  /** Only when the destination was left open: what was compared and which city won. */
  anywhere?: { city: string; compared: Array<{ city: string; flightPrice: number }> };
}

export interface Place {
  id: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  /** Guest rating out of 5 and the number of reviews behind it (suggestions only). */
  rating?: number;
  ratingCount?: number;
}

export interface RouteStep {
  mode: string;
  instruction?: string;
  line?: string;
  vehicle?: string;
  from?: string;
  to?: string;
  seconds: number;
}

export interface Leg {
  from: string;
  mode: 'TRANSIT' | 'WALK' | 'DRIVE';
  transitAvailable: boolean;
  minutes: number;
  meters: number;
  steps: RouteStep[];
}

export interface Stop {
  place: Place;
  leg: Leg | null;
}

export interface ItineraryDay {
  day: number;
  stops: Stop[];
  totalTravelMinutes: number;
  warnings: string[];
}

export interface Itinerary {
  hotel: Place;
  days: ItineraryDay[];
  unresolved: string[];
}

/** How to get from one city of the trip to the next. */
export interface Transfer {
  from: string;
  to: string;
  leg: Leg | null;
}

/** What the server understood from a trip described in words; every field it could not read is null. */
export interface ParsedTrip {
  scope: TripScope;
  origin: string | null;
  stops: Array<{ city: string; nights: number | null }>;
  departure: string | null;
  returnDate: string | null;
  travelers: number | null;
  maxBudgetUsd: number | null;
  /** A sentence about assumptions made or fields left empty. */
  note: string | null;
}

/** One city of a chat comparison: its cheapest round trip among the dates tried. */
export interface ComparisonRow {
  city: string;
  /** The city with its country: what the planner gets. */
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

/** Search results shown in the chat, built by the server's code (never written by the model). */
export type ChatCard =
  | {
      kind: 'flights';
      origin: string;
      destination: string;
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
      failed: string[];
    }
  | {
      kind: 'stays';
      place: string;
      checkIn: string;
      checkOut: string;
      travelers: number;
      /** What the traveler asked for, if anything. */
      query?: string;
      /** True when these properties carry the name asked for; false when they are only the closest results. */
      matched: boolean;
      stays: Stay[];
    };

/** One hotel or rental from a search. */
export interface Stay {
  name: string;
  type: 'hotel' | 'rental';
  category?: string;
  rating?: number;
  totalPrice: number;
  pricePerNight: number;
  link: string;
}

export type ChatEvent =
  | { type: 'status'; text: string }
  | { type: 'card'; card: ChatCard }
  | { type: 'message'; text: string; memo?: string }
  | { type: 'error'; message: string };
