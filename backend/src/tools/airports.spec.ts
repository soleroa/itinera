import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { INTERNATIONAL_AIRPORTS, isAmbiguousCity, qualifyCity, resolveKnownAirports, splitPlace } from './airports';

describe('INTERNATIONAL_AIRPORTS', () => {
  it('keys are lowercase and accent-free, so lookups after normalizing always hit', () => {
    for (const key of Object.keys(INTERNATIONAL_AIRPORTS)) {
      assert.equal(key, key.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase());
    }
  });

  it('only has 3-letter IATA codes', () => {
    for (const codes of Object.values(INTERNATIONAL_AIRPORTS)) {
      assert.ok(codes.length > 0 && codes.every((c) => /^[A-Z]{3}$/.test(c)));
    }
  });

  it('resolves the namesake cities to the right continent', () => {
    assert.deepEqual(INTERNATIONAL_AIRPORTS['venice'], ['VCE']);
    assert.deepEqual(INTERNATIONAL_AIRPORTS['athens'], ['ATH']);
    assert.deepEqual(INTERNATIONAL_AIRPORTS['naples'], ['NAP']);
    assert.deepEqual(INTERNATIONAL_AIRPORTS['florence'], ['FLR']);
  });

  it('covers every city the form suggests for a country', () => {
    // popular-cities.ts lives in the frontend; keep the names we suggest by default resolvable.
    for (const city of ['rome', 'florence', 'venice', 'milan', 'madrid', 'barcelona', 'paris', 'lisbon', 'tokyo', 'kyoto']) {
      assert.ok(INTERNATIONAL_AIRPORTS[city], city);
    }
  });
});

describe('resolveKnownAirports: namesake cities', () => {
  it('uses the country when the place is qualified', () => {
    assert.deepEqual(resolveKnownAirports('Córdoba, Argentina'), ['COR']);
    assert.deepEqual(resolveKnownAirports('Córdoba, Spain'), ['ODB']);
    assert.deepEqual(resolveKnownAirports('Athens, Greece'), ['ATH']);
    assert.deepEqual(resolveKnownAirports('Athens, United States'), ['AHN']);
    assert.deepEqual(resolveKnownAirports('Venice, USA'), ['VNC']);
    assert.deepEqual(resolveKnownAirports('Santiago, Spain'), ['SCQ']);
    assert.deepEqual(resolveKnownAirports('San José, Costa Rica'), ['SJO']);
    assert.deepEqual(resolveKnownAirports('San Juan, Puerto Rico'), ['SJU']);
  });

  it('never hands an Argentine airport to a namesake abroad: it searches instead', () => {
    assert.equal(resolveKnownAirports('Córdoba, Mexico'), null);
    assert.equal(resolveKnownAirports('Santa Fe, Colombia'), null);
  });

  it('keeps the plain name working: the first country listed wins', () => {
    assert.deepEqual(resolveKnownAirports('Cordoba'), ['COR']);
    assert.deepEqual(resolveKnownAirports('Athens'), ['ATH']);
    assert.deepEqual(resolveKnownAirports('Venice'), ['VCE']);
    assert.deepEqual(resolveKnownAirports('Santa Fe'), ['SFN']);
  });

  it('ignores the country of a city that has no namesake', () => {
    assert.deepEqual(resolveKnownAirports('Bariloche, Argentina'), ['BRC']);
    assert.deepEqual(resolveKnownAirports('Rome, Italy'), ['FCO', 'CIA']);
    assert.equal(resolveKnownAirports('Atlantis, Nowhere'), null);
  });

  it('knows the namesake cities it promises', () => {
    for (const city of ['cordoba', 'athens', 'venice', 'naples', 'florence', 'valencia', 'santiago', 'san jose', 'cartagena', 'la paz', 'san juan', 'santa fe', 'trinidad']) {
      assert.ok(isAmbiguousCity(city), city);
      assert.ok(resolveKnownAirports(city), city);
    }
  });
});

describe('qualifying a suggestion', () => {
  it('adds the country of a namesake city only', () => {
    assert.equal(qualifyCity('Córdoba', 'Andalusia, Spain'), 'Córdoba, Spain');
    assert.equal(qualifyCity('Athens', 'GA, USA'), 'Athens, USA');
    assert.equal(qualifyCity('Bariloche', 'Río Negro, Argentina'), 'Bariloche');
    assert.equal(qualifyCity('Córdoba', ''), 'Córdoba');
  });

  it('splits a qualified place and understands common country spellings', () => {
    assert.deepEqual(splitPlace('Córdoba, España'), { city: 'cordoba', country: 'spain' });
    assert.deepEqual(splitPlace('Athens, USA'), { city: 'athens', country: 'united states' });
    assert.deepEqual(splitPlace('Rome'), { city: 'rome', country: null });
  });
});
