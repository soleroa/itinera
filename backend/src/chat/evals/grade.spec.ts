import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { grade } from './grade';

const search = { origin: 'Buenos Aires', destination: 'FCO+CIA', departureDate: '2027-03-15', returnDate: '2027-03-25', passengers: 1 };
const reply = (text: string) => [{ type: 'message' as const, text }];

describe('eval grader', () => {
  it('accepts a run that does what was expected', () => {
    const expected = { origin: 'Buenos Aires', nights: 10, month: '2027-03', includes: ['CIA'] };
    assert.deepEqual(grade(expected, [search], reply('Roma, US$ 500.'), [500]), []);
  });

  it('says what is wrong, including a price no result has', () => {
    const failures = grade({ travelers: 2, excludes: ['FCO'] }, [search], reply('Sale 450 dólares.'), [500]);
    assert.equal(failures.length, 3);
    assert.ok(failures.some((f) => f.includes('450')));
  });

  it('reads thousands written with thin spaces, and catches a total called per person', () => {
    const two = { ...search, passengers: 2 };
    assert.deepEqual(grade({ budget: undefined }, [two], reply('Entra en USD 2\u202f500.'), [2500]), []);
    assert.equal(grade({}, [two], reply('Unos USD 700 por persona.'), [700]).length, 1);
  });

  it('fails a search where none was wanted', () => {
    assert.equal(grade({ noSearch: true }, [search], reply('ok'), []).length, 1);
  });
});
