import { describe, expect, it } from 'vitest';
import { popularCities } from './popular-cities';

describe('popularCities', () => {
  it('finds a country in English or Spanish, ignoring case and accents', () => {
    expect(popularCities('Italy')).toContain('Rome');
    expect(popularCities('  ITALIA ')).toEqual(popularCities('italy'));
    expect(popularCities('España')).toContain('Madrid');
    expect(popularCities('Japón')).toContain('Tokyo');
  });

  it('returns nothing for a place it does not know', () => {
    expect(popularCities('Atlantis')).toEqual([]);
    expect(popularCities('')).toEqual([]);
  });
});
