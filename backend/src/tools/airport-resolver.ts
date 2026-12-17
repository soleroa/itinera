import { Injectable, Logger } from '@nestjs/common';
import data from './airport-data.json';
import { haversineKm } from '../itinerary/geo';
import { GoogleMapsClient } from '../itinerary/google-maps.client';

/** Code, latitude, longitude, country (ISO), city served, 1 if a large airport, the city's population. */
type Row = [string, number, number, string, string, number, number];
const AIRPORTS = data as unknown as Row[];
const BY_CODE = new Map(AIRPORTS.map((row) => [row[0], row]));

/** Airports this close to the chosen place are all searched together. */
const NEAR_KM = 100;
/** With none that close, the closest one within this distance. */
const FAR_KM = 300;
const MAX_NEARBY = 5;
/** How far Google's pin for an airport may be from the one in the data file. */
const SAME_AIRPORT_KM = 5;
const MAX_CITIES = 6;

export interface CityAirports {
  city: string;
  airports: string[];
}

/** From a place on Google Places to the airports that serve it, by distance. */
@Injectable()
export class AirportResolver {
  private readonly logger = new Logger(AirportResolver.name);

  constructor(private readonly maps: GoogleMapsClient) {}

  /** Airports around a city, large ones first; empty if Google can't place it. */
  async near(place: string): Promise<string[]> {
    try {
      const found = await this.maps.findPlace(place);
      if (!found) return [];
      const byDistance = AIRPORTS.map((row) => ({
        code: row[0],
        large: row[5],
        km: haversineKm(found, { lat: row[1], lng: row[2] }),
      }))
        .filter((a) => a.km <= FAR_KM)
        .sort((a, b) => a.km - b.km);
      const close = byDistance.filter((a) => a.km <= NEAR_KM).sort((a, b) => b.large - a.large || a.km - b.km);
      return (close.length > 0 ? close.slice(0, MAX_NEARBY) : byDistance.slice(0, 1)).map((a) => a.code);
    } catch (error) {
      this.logger.warn(`Could not locate "${place}": ${error instanceof Error ? error.message : error}`);
      return [];
    }
  }

  /** The cities of a country's main international airports (as Google lists them), biggest first. */
  async mainCities(country: string): Promise<CityAirports[]> {
    const rows = (await this.maps.internationalAirports(country))
      .map((place) =>
        AIRPORTS.filter((row) => row[5] === 1)
          .map((row) => ({ row, km: haversineKm(place, { lat: row[1], lng: row[2] }) }))
          .filter((a) => a.km <= SAME_AIRPORT_KM)
          .sort((a, b) => a.km - b.km)[0]?.row,
      )
      .filter((row): row is Row => !!row);
    // Google may slip in a neighbor's airport: keep the country most of the results are in.
    const count = (iso: string) => rows.filter((r) => r[3] === iso).length;
    const iso = [...rows].sort((a, b) => count(b[3]) - count(a[3]))[0]?.[3];
    const cities = new Map<string, string[]>();
    for (const [code, , , rowIso, city] of [...rows].sort((a, b) => b[6] - a[6])) {
      if (rowIso !== iso) continue;
      const codes = cities.get(city) ?? [];
      if (!codes.includes(code)) cities.set(city, [...codes, code]);
    }
    return [...cities].slice(0, MAX_CITIES).map(([city, airports]) => ({ city, airports }));
  }
}

/** Whether `code` is an airport in the data file. */
export function isAirportCode(code: string): boolean {
  return BY_CODE.has(code);
}
