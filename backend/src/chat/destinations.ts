/**
 * Where "anywhere in Europe" looks: well-connected cities, with their airport codes so no lookup is
 * needed. A fixed list on purpose: each city costs a flight search of a few seconds.
 */
export interface Destination {
  city: string;
  airports: string;
  /** How to ask for hotels, when the name alone is ambiguous. */
  stayCity?: string;
}

const PLACES = {
  argentina: [
    { city: 'Bariloche', airports: 'BRC', stayCity: 'Bariloche, Argentina' },
    { city: 'Mendoza', airports: 'MDZ', stayCity: 'Mendoza, Argentina' },
    { city: 'Salta', airports: 'SLA', stayCity: 'Salta, Argentina' },
    { city: 'Iguazú', airports: 'IGR', stayCity: 'Puerto Iguazú, Argentina' },
    { city: 'Córdoba', airports: 'COR', stayCity: 'Córdoba, Argentina' },
    { city: 'Ushuaia', airports: 'USH', stayCity: 'Ushuaia, Argentina' },
    { city: 'El Calafate', airports: 'FTE', stayCity: 'El Calafate, Argentina' },
    { city: 'Tucumán', airports: 'TUC', stayCity: 'San Miguel de Tucumán, Argentina' },
  ],
  south_america: [
    { city: 'Montevideo', airports: 'MVD', stayCity: 'Montevideo, Uruguay' },
    { city: 'Santiago', airports: 'SCL', stayCity: 'Santiago, Chile' },
    { city: 'Florianópolis', airports: 'FLN', stayCity: 'Florianópolis, Brazil' },
    { city: 'Rio de Janeiro', airports: 'GIG+SDU', stayCity: 'Rio de Janeiro, Brazil' },
    { city: 'São Paulo', airports: 'GRU+CGH', stayCity: 'São Paulo, Brazil' },
  ],
  europe: [
    { city: 'Madrid', airports: 'MAD', stayCity: 'Madrid, Spain' },
    { city: 'Barcelona', airports: 'BCN', stayCity: 'Barcelona, Spain' },
    { city: 'Lisbon', airports: 'LIS', stayCity: 'Lisbon, Portugal' },
    { city: 'Porto', airports: 'OPO', stayCity: 'Porto, Portugal' },
    { city: 'Rome', airports: 'FCO+CIA', stayCity: 'Rome, Italy' },
    { city: 'Milan', airports: 'MXP+LIN+BGY', stayCity: 'Milan, Italy' },
    { city: 'Paris', airports: 'CDG+ORY', stayCity: 'Paris, France' },
    { city: 'London', airports: 'LHR+LGW', stayCity: 'London, United Kingdom' },
    { city: 'Amsterdam', airports: 'AMS', stayCity: 'Amsterdam, Netherlands' },
    { city: 'Berlin', airports: 'BER', stayCity: 'Berlin, Germany' },
    { city: 'Frankfurt', airports: 'FRA', stayCity: 'Frankfurt, Germany' },
    { city: 'Vienna', airports: 'VIE', stayCity: 'Vienna, Austria' },
    { city: 'Athens', airports: 'ATH', stayCity: 'Athens, Greece' },
    { city: 'Istanbul', airports: 'IST+SAW', stayCity: 'Istanbul, Turkey' },
  ],
} satisfies Record<string, Destination[]>;

export const REGIONS: Record<string, Destination[]> = {
  ...PLACES,
  /** Everything a short trip from Argentina can reach. */
  short_haul: [...PLACES.argentina, ...PLACES.south_america],
};
