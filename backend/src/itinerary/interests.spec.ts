import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { INTEREST_KEYS, isInterest, placesSearchFor } from './interests';

describe('interests', () => {
  it('recognises only known interests, not inherited object keys', () => {
    assert.ok(isInterest('museums'));
    assert.equal(isInterest('toString'), false);
    assert.equal(isInterest(5), false);
  });

  it('keeps the general search when there is no interest', () => {
    assert.deepEqual(placesSearchFor('Rome'), {
      textQuery: 'top tourist attractions in Rome',
      includedType: 'tourist_attraction',
    });
  });

  it('builds a query for every interest, narrowing by type when one fits', () => {
    for (const key of INTEREST_KEYS) {
      assert.match(placesSearchFor('Rome', key).textQuery, /Rome/);
    }
    assert.equal(placesSearchFor('Rome', 'museums').includedType, 'museum');
    assert.equal(placesSearchFor('Rome', 'beaches').includedType, undefined);
  });
});
