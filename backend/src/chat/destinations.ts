import { splitPlace } from '../tools/airports';

/**
 * Where "anywhere in Europe" looks: well-connected cities, with their airport codes so no lookup is
 * needed. A fixed list on purpose: each city costs a flight search of a few seconds.
 */
export const KINDS = ['beach', 'snow', 'nature', 'city'] as const;
export type Kind = (typeof KINDS)[number];

export interface Destination {
  city: string;
  airports: string;
  /** How to ask for hotels: with the country, or "Mendoza" finds hotels in Oklahoma. */
  stayCity: string;
  /** What one goes there for, and in which months (1-12) it is in season. */
  kinds: Partial<Record<Kind, number[]>>;
  /** Only looked at when a kind is asked for, so a whole region stays quick to compare. */
  onlyByKind?: boolean;
}

export type Region = 'argentina' | 'south_america' | 'caribbean' | 'europe';

const ALL_YEAR = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const SOUTH_SUMMER = [12, 1, 2, 3];
const SOUTH_WINTER = [6, 7, 8, 9];
const NORTH_SUMMER = [6, 7, 8, 9];

const place = (
  city: string,
  airports: string,
  country: string,
  kinds: Destination['kinds'],
  more: { stayName?: string; onlyByKind?: boolean } = {},
): Destination => ({
  city,
  airports,
  stayCity: `${more.stayName ?? city}, ${country}`,
  kinds,
  ...(more.onlyByKind ? { onlyByKind: true } : {}),
});
const extra = { onlyByKind: true };
const bigCity = { city: ALL_YEAR };

const PLACES: Record<Region, Destination[]> = {
  argentina: [
    place('Bariloche', 'BRC', 'Argentina', { snow: SOUTH_WINTER, nature: ALL_YEAR }),
    place('Mendoza', 'MDZ', 'Argentina', { nature: ALL_YEAR, city: ALL_YEAR }),
    place('Salta', 'SLA', 'Argentina', { nature: ALL_YEAR }),
    place('Iguazú', 'IGR', 'Argentina', { nature: ALL_YEAR }, { stayName: 'Puerto Iguazú' }),
    place('Córdoba', 'COR', 'Argentina', bigCity),
    place('Ushuaia', 'USH', 'Argentina', { snow: SOUTH_WINTER, nature: ALL_YEAR }),
    place('El Calafate', 'FTE', 'Argentina', { nature: ALL_YEAR }),
    place('Tucumán', 'TUC', 'Argentina', bigCity, { stayName: 'San Miguel de Tucumán' }),
    place('Mar del Plata', 'MDQ', 'Argentina', { beach: SOUTH_SUMMER }, extra),
    place('San Martín de los Andes', 'CPC', 'Argentina', { snow: SOUTH_WINTER, nature: ALL_YEAR }, extra),
  ],
  south_america: [
    place('Montevideo', 'MVD', 'Uruguay', bigCity),
    place('Santiago', 'SCL', 'Chile', { snow: SOUTH_WINTER, city: ALL_YEAR }),
    place('Florianópolis', 'FLN', 'Brazil', { beach: [11, 12, 1, 2, 3, 4] }),
    place('Rio de Janeiro', 'GIG+SDU', 'Brazil', { beach: [10, 11, 12, 1, 2, 3, 4], city: ALL_YEAR }),
    place('São Paulo', 'GRU+CGH', 'Brazil', bigCity),
    place('Salvador', 'SSA', 'Brazil', { beach: ALL_YEAR }, extra),
    place('Natal', 'NAT', 'Brazil', { beach: ALL_YEAR }, extra),
  ],
  caribbean: [
    place('Cancún', 'CUN', 'Mexico', { beach: ALL_YEAR }),
    place('Punta Cana', 'PUJ', 'Dominican Republic', { beach: ALL_YEAR }),
    place('Aruba', 'AUA', 'Aruba', { beach: ALL_YEAR }),
    place('Cartagena', 'CTG', 'Colombia', { beach: ALL_YEAR, city: ALL_YEAR }),
  ],
  europe: [
    place('Madrid', 'MAD', 'Spain', bigCity),
    place('Barcelona', 'BCN', 'Spain', { beach: NORTH_SUMMER, city: ALL_YEAR }),
    place('Lisbon', 'LIS', 'Portugal', bigCity),
    place('Porto', 'OPO', 'Portugal', bigCity),
    place('Rome', 'FCO+CIA', 'Italy', bigCity),
    place('Milan', 'MXP+LIN+BGY', 'Italy', bigCity),
    place('Paris', 'CDG+ORY', 'France', bigCity),
    place('London', 'LHR+LGW', 'United Kingdom', bigCity),
    place('Amsterdam', 'AMS', 'Netherlands', bigCity),
    place('Berlin', 'BER', 'Germany', bigCity),
    place('Frankfurt', 'FRA', 'Germany', bigCity),
    place('Vienna', 'VIE', 'Austria', bigCity),
    place('Athens', 'ATH', 'Greece', bigCity),
    place('Istanbul', 'IST+SAW', 'Turkey', bigCity),
    place('Málaga', 'AGP', 'Spain', { beach: NORTH_SUMMER }, extra),
    place('Palma de Mallorca', 'PMI', 'Spain', { beach: NORTH_SUMMER }, extra),
    place('Nice', 'NCE', 'France', { beach: NORTH_SUMMER }, extra),
    place('Santorini', 'JTR', 'Greece', { beach: NORTH_SUMMER }, extra),
  ],
};

/** `short_haul` is everything a short trip from Argentina reaches without crossing an ocean or the equator. */
const GROUPS = {
  argentina: ['argentina'],
  south_america: ['south_america'],
  caribbean: ['caribbean'],
  europe: ['europe'],
  short_haul: ['argentina', 'south_america'],
} satisfies Record<string, Region[]>;

export const REGIONS = Object.keys(GROUPS);

/** The listed destination for a name, "Mendoza" or "Mendoza, Argentina"; a different country is no match. */
export function findDestination(name: string): Destination | undefined {
  const { city, country } = splitPlace(name);
  return Object.values(PLACES)
    .flat()
    .find((d) => {
      const known = splitPlace(d.stayCity);
      return (splitPlace(d.city).city === city || known.city === city) && (!country || known.country === country);
    });
}

/**
 * The cities to compare: a region's usual ones, or, for a kind of trip, those in season that month.
 * With a kind and no region, everywhere but Europe (a different price range) is considered.
 */
export function destinationsFor(region: string | undefined, kind?: Kind, month?: number): Destination[] {
  const regions: Region[] | undefined = region
    ? GROUPS[region as keyof typeof GROUPS]
    : kind
      ? ['argentina', 'south_america', 'caribbean']
      : undefined;
  const places = (regions ?? []).flatMap((r) => PLACES[r]);
  if (!kind) return places.filter((p) => !p.onlyByKind);
  return places.filter((p) => p.kinds[kind]?.includes(month!));
}
