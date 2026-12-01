import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException } from '@nestjs/common';
import { asObject, cleanText, requireText } from './validation';
import { TripPlannerService } from '../planner/trip-planner.service';
import { agentEnabled } from '../app.module';
import { withTimeout } from '../tools/flights.tool';

describe('validation helpers', () => {
  it('cleanText trims and rejects non-strings, blanks and very long text', () => {
    assert.equal(cleanText('  Rome '), 'Rome');
    assert.equal(cleanText(42), undefined);
    assert.equal(cleanText('   '), undefined);
    assert.equal(cleanText('x'.repeat(500)), undefined);
  });

  it('requireText throws a 400', () => {
    assert.throws(() => requireText(undefined, 'from'), BadRequestException);
  });

  it('asObject rejects null, arrays and primitives', () => {
    for (const bad of [null, [], 'x', 3]) {
      assert.throws(() => asObject(bad), BadRequestException);
    }
    assert.deepEqual(asObject({ a: 1 }), { a: 1 });
  });
});

describe('TripPlannerService.validate hardening', () => {
  const planner = new TripPlannerService({} as never, {} as never);
  const valid = {
    origin: 'Buenos Aires',
    destination: 'Bariloche',
    departure: '2026-12-15',
    returnDate: '2026-12-22',
    travelers: 2,
    maxBudget: 2500,
  };

  it('accepts a normal request', () => {
    assert.equal(planner.validate(valid).destination, 'Bariloche');
  });

  it('answers 400, not a crash, when origin is not text', () => {
    assert.throws(() => planner.validate({ ...valid, origin: 5 as never }), BadRequestException);
  });

  it('rejects a body that is not an object', () => {
    assert.throws(() => planner.validate(null as never), BadRequestException);
  });

  it('caps travelers and trip length', () => {
    assert.throws(() => planner.validate({ ...valid, travelers: 500 }), BadRequestException);
    assert.throws(
      () => planner.validate({ ...valid, returnDate: '2027-03-01' }),
      /at most 30 nights/,
    );
  });

  it('rejects a non-finite budget', () => {
    assert.throws(() => planner.validate({ ...valid, maxBudget: Infinity }), BadRequestException);
  });
});

describe('agentEnabled', () => {
  it('is off unless ENABLE_AGENT=true', () => {
    assert.equal(agentEnabled({}), false);
    assert.equal(agentEnabled({ ENABLE_AGENT: 'false' }), false);
    assert.equal(agentEnabled({ ENABLE_AGENT: 'true' }), true);
  });
});

describe('withTimeout', () => {
  it('rejects when the work outlasts the deadline', async () => {
    await assert.rejects(withTimeout(new Promise(() => {}), 20, 'Search'), /Search timed out after 20 ms/);
  });
  it('passes the result through when the work is fast', async () => {
    assert.equal(await withTimeout(Promise.resolve(7), 1000, 'Search'), 7);
  });
});
