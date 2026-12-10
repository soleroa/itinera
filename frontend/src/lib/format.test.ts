import { describe, expect, it } from 'vitest';
import {
  compactCount,
  formatDateRange,
  formatDuration,
  formatUsd,
  nightsBetween,
  plural,
  returnTimes,
  splitDateTime,
  tripTitle,
} from './format';

describe('format', () => {
  it('formats USD without decimals', () => {
    expect(formatUsd(1234.56)).toBe('$1,235');
    expect(formatUsd(0)).toBe('$0');
  });

  it('formats a date range from ISO dates without timezone drift', () => {
    expect(formatDateRange('2026-12-01', '2026-12-04')).toBe('Dec 1 – Dec 4');
  });

  it('counts nights, at least one', () => {
    expect(nightsBetween('2026-12-01', '2026-12-04')).toBe(3);
    expect(nightsBetween('2026-12-01', '2026-12-01')).toBe(1);
  });

  it('shows flight times as written, in the airport local time', () => {
    expect(splitDateTime('2026-11-28T08:40:00-03:00')).toEqual({ date: 'Nov 28', time: '08:40' });
    expect(splitDateTime('garbage')).toEqual({ date: 'garbage', time: '' });
  });

  it('formats durations', () => {
    expect(formatDuration(45)).toBe('45 min');
    expect(formatDuration(120)).toBe('2 h');
    expect(formatDuration(135)).toBe('2 h 15 min');
  });

  it('pluralizes', () => {
    expect(plural(1, 'night')).toBe('1 night');
    expect(plural(3, 'night')).toBe('3 nights');
    expect(plural(2, 'city', 'cities')).toBe('2 cities');
  });

  it('titles a route and compacts counts', () => {
    expect(tripTitle({ stops: [{ city: 'Rome' }, { city: 'Florence' }, { city: 'Venice' }] })).toBe(
      'Rome · Florence · Venice',
    );
    expect(compactCount(950)).toBe('950');
    expect(compactCount(12400)).toBe('12k');
  });

  it('shows the times of a return leg', () => {
    expect(returnTimes({ departure: '2027-05-20T06:00:00+02:00', arrival: '2027-05-20T09:30:00-03:00' })).toBe(
      'May 20 06:00 → 09:30',
    );
  });
});
