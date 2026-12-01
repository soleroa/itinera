/**
 * What a traveler can say they like. Each interest becomes a Google Places text search, so the
 * suggestions stay real, rated places in the destination and no LLM is involved.
 * `type` narrows the search to a Places (New) Table A type when one fits; some interests
 * (beaches, nightlife) have none, so the query alone does the work.
 */
export const INTERESTS = {
  beaches: { label: 'Beaches', query: (city: string) => `best beaches in ${city}` },
  museums: { label: 'Museums', query: (city: string) => `best museums in ${city}`, type: 'museum' },
  history: {
    label: 'History',
    query: (city: string) => `historic landmarks and monuments in ${city}`,
    type: 'historical_landmark',
  },
  nature: { label: 'Nature', query: (city: string) => `best parks, viewpoints and nature spots in ${city}` },
  food: { label: 'Food', query: (city: string) => `best local restaurants in ${city}`, type: 'restaurant' },
  nightlife: { label: 'Nightlife', query: (city: string) => `best bars and nightlife in ${city}` },
} as const satisfies Record<string, { label: string; query: (city: string) => string; type?: string }>;

export type InterestKey = keyof typeof INTERESTS;

export const INTEREST_KEYS = Object.keys(INTERESTS) as InterestKey[];

export function isInterest(value: unknown): value is InterestKey {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(INTERESTS, value);
}

/** The Places text search for a destination: its general top attractions, or those of one interest. */
export function placesSearchFor(destination: string, interest?: InterestKey): { textQuery: string; includedType?: string } {
  if (!interest) {
    return { textQuery: `top tourist attractions in ${destination}`, includedType: 'tourist_attraction' };
  }
  const { query, ...rest } = INTERESTS[interest];
  const type = 'type' in rest ? rest.type : undefined;
  return { textQuery: query(destination), ...(type ? { includedType: type } : {}) };
}
