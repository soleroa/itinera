/**
 * Where "anywhere in Europe" looks: well-connected cities, with their airport codes so no lookup is
 * needed. A fixed list on purpose: each city costs a flight search of a few seconds.
 */
export const REGIONS: Record<string, Array<{ city: string; airports: string }>> = {
  europe: [
    { city: 'Madrid', airports: 'MAD' },
    { city: 'Barcelona', airports: 'BCN' },
    { city: 'Lisbon', airports: 'LIS' },
    { city: 'Porto', airports: 'OPO' },
    { city: 'Rome', airports: 'FCO+CIA' },
    { city: 'Milan', airports: 'MXP+LIN+BGY' },
    { city: 'Paris', airports: 'CDG+ORY' },
    { city: 'London', airports: 'LHR+LGW' },
    { city: 'Amsterdam', airports: 'AMS' },
    { city: 'Berlin', airports: 'BER' },
    { city: 'Frankfurt', airports: 'FRA' },
    { city: 'Vienna', airports: 'VIE' },
    { city: 'Athens', airports: 'ATH' },
    { city: 'Istanbul', airports: 'IST+SAW' },
  ],
};
