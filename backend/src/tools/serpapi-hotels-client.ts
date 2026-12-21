import { Injectable } from '@nestjs/common';
import { fetchWithTimeout } from '../common/http';
import { TtlCache } from '../common/ttl-cache';

interface SerpApiPrice {
  extracted_lowest?: number;
}

export interface SerpApiProperty {
  type?: string;
  name: string;
  link?: string;
  overall_rating?: number;
  hotel_class?: string;
  rate_per_night?: SerpApiPrice;
  total_rate?: SerpApiPrice;
}

interface SerpApiHotelsResponse extends Partial<SerpApiProperty> {
  error?: string;
  properties?: SerpApiProperty[];
}

/** Real prices and availability from Google Hotels, via SerpApi (https://serpapi.com). */
@Injectable()
export class SerpApiHotelsClient {
  private readonly baseUrl =
    process.env.SERPAPI_BASE_URL ?? 'https://serpapi.com/search.json';

  // SerpApi searches are the scarcest quota: identical searches within 30 min are served from memory.
  private readonly cache = new TtlCache<SerpApiProperty[]>(30 * 60_000, 200);

  search(
    ciudad: string,
    checkIn: string,
    checkOut: string,
    adults: number,
  ): Promise<SerpApiProperty[]> {
    const key = [ciudad.toLowerCase(), checkIn, checkOut, adults].join('|');
    return this.cache.get(key, () => this.fetchHotels(ciudad, checkIn, checkOut, adults));
  }

  private async fetchHotels(
    ciudad: string,
    checkIn: string,
    checkOut: string,
    adults: number,
  ): Promise<SerpApiProperty[]> {
    const apiKey = process.env.SERPAPI_KEY;
    if (!apiKey) {
      throw new Error('Missing SERPAPI_KEY environment variable.');
    }

    const params = new URLSearchParams({
      engine: 'google_hotels',
      q: ciudad,
      check_in_date: checkIn,
      check_out_date: checkOut,
      adults: String(adults),
      currency: 'USD',
      hl: 'en',
      gl: 'us',
      api_key: apiKey,
    });
    const response = await fetchWithTimeout(`${this.baseUrl}?${params}`);
    const data = (await response.json()) as SerpApiHotelsResponse;

    if (!response.ok || data.error) {
      // SerpApi's message does not include the key, but the URL is not dumped either.
      throw new Error(
        `SerpApi responded ${response.status}: ${data.error ?? 'unknown error'}`,
      );
    }
    // A search that names one property gets that property on its own, not a list.
    if (!data.properties && data.name && data.rate_per_night) return [data as SerpApiProperty];
    return data.properties ?? [];
  }
}
