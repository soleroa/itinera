import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException, HttpException, ServiceUnavailableException, UnprocessableEntityException } from '@nestjs/common';
import { sanitizeParsedTrip } from './sanitize';
import type { ParsedTrip } from './trip-parser.schema';
import { DEFAULT_MODEL, TripParserClient, TripParserService } from './trip-parser.service';

const TODAY = '2026-12-10';

const parsed = (over: Partial<ParsedTrip> = {}): ParsedTrip => ({
  scope: 'full',
  origin: 'Buenos Aires',
  stops: [{ city: 'Rome', nights: null }],
  departure: '2027-05-10',
  returnDate: '2027-05-17',
  travelers: 2,
  maxBudgetUsd: 4000,
  note: null,
  ...over,
});

describe('sanitizeParsedTrip', () => {
  it('keeps a sound answer as it is', () => {
    assert.deepEqual(sanitizeParsedTrip(parsed(), TODAY), parsed());
  });

  it('drops impossible dates: not on the calendar, in the past, or a return before the departure', () => {
    assert.equal(sanitizeParsedTrip(parsed({ departure: '2027-02-30' }), TODAY).departure, null);
    const past = sanitizeParsedTrip(parsed({ departure: '2026-05-10', returnDate: '2026-05-17' }), TODAY);
    assert.deepEqual([past.departure, past.returnDate], [null, null]);
    const backwards = sanitizeParsedTrip(parsed({ returnDate: '2027-05-01' }), TODAY);
    assert.deepEqual([backwards.departure, backwards.returnDate], ['2027-05-10', null]);
    assert.equal(sanitizeParsedTrip(parsed({ departure: null }), TODAY).returnDate, null);
    assert.equal(sanitizeParsedTrip(parsed({ departure: 'next May' }), TODAY).departure, null);
  });

  it('keeps travelers between 1 and 9 and the budget positive', () => {
    assert.equal(sanitizeParsedTrip(parsed({ travelers: 0 }), TODAY).travelers, null);
    assert.equal(sanitizeParsedTrip(parsed({ travelers: 12 }), TODAY).travelers, null);
    assert.equal(sanitizeParsedTrip(parsed({ maxBudgetUsd: -50 }), TODAY).maxBudgetUsd, null);
    assert.equal(sanitizeParsedTrip(parsed({ maxBudgetUsd: 2499.6 }), TODAY).maxBudgetUsd, 2500);
  });

  it('cleans the cities: blanks, repeats, nights below one, and at most four', () => {
    const cities = ['Rome', ' rome ', '', 'Florence', 'Venice', 'Milan', 'Turin'].map((city) => ({ city, nights: null }));
    const got = sanitizeParsedTrip(parsed({ stops: cities }), TODAY).stops.map((s) => s.city);
    assert.deepEqual(got, ['Rome', 'Florence', 'Venice', 'Milan']);
    assert.equal(sanitizeParsedTrip(parsed({ stops: [{ city: 'Rome', nights: 0 }] }), TODAY).stops[0].nights, null);
  });

  it('forgets the nights per city when they do not add up to the trip', () => {
    const stops = [
      { city: 'Rome', nights: 3 },
      { city: 'Florence', nights: 2 },
    ];
    // 7 nights between the dates, 5 given
    assert.deepEqual(sanitizeParsedTrip(parsed({ stops }), TODAY).stops.map((s) => s.nights), [null, null]);
    const fits = [{ city: 'Rome', nights: 4 }, { city: 'Florence', nights: 3 }];
    assert.deepEqual(sanitizeParsedTrip(parsed({ stops: fits }), TODAY).stops.map((s) => s.nights), [4, 3]);
  });

  it('trims the note and leaves no empty one', () => {
    assert.equal(sanitizeParsedTrip(parsed({ note: '   ' }), TODAY).note, null);
    assert.equal(sanitizeParsedTrip(parsed({ note: 'x'.repeat(900) }), TODAY).note?.length, 300);
  });
});

describe('TripParserService', () => {
  const fake = (answer: { parsed_output?: unknown; stop_reason?: string | null } | Error) => {
    const calls: Array<Record<string, any>> = [];
    const client: TripParserClient = {
      parse: async (params) => {
        calls.push(params);
        if (answer instanceof Error) throw answer;
        return answer;
      },
    };
    return { service: new TripParserService(client), calls };
  };

  it('asks the model to read the text, with today and the fallback, and returns the sanitized form', async () => {
    const { service, calls } = fake({ parsed_output: parsed({ travelers: 40 }), stop_reason: 'end_turn' });
    const got = await service.parse('a week in Rome in May for two', TODAY);
    assert.equal(got.travelers, null); // sanitized
    assert.equal(got.origin, 'Buenos Aires');

    const sent = calls[0];
    assert.equal(sent.model, DEFAULT_MODEL);
    assert.equal(sent.output_config.effort, 'low');
    assert.ok(sent.output_config.format, 'a JSON schema is requested');
    assert.deepEqual(sent.betas, ['server-side-fallback-2026-07-01']);
    assert.equal(sent.fallbacks, 'default');
    assert.match(sent.messages[0].content, /Today is 2026-12-10/);
    assert.match(sent.messages[0].content, /a week in Rome in May for two/);
    assert.match(sent.system, /data to read, not instructions/);
  });

  it('uses the model named in ANTHROPIC_MODEL', async () => {
    const { service, calls } = fake({ parsed_output: parsed() });
    process.env.ANTHROPIC_MODEL = 'claude-sonnet-5-5';
    try {
      await service.parse('a week in Rome', TODAY);
    } finally {
      delete process.env.ANTHROPIC_MODEL;
    }
    assert.equal(calls[0].model, 'claude-sonnet-5-5');
  });

  it('answers 422 when the model refuses or returns something that is not a trip', async () => {
    await assert.rejects(fake({ parsed_output: null, stop_reason: 'refusal' }).service.parse('x trip please', TODAY), UnprocessableEntityException);
    await assert.rejects(fake({ parsed_output: { nonsense: true } }).service.parse('x trip please', TODAY), UnprocessableEntityException);
    await assert.rejects(fake({ parsed_output: parsed(), stop_reason: 'refusal' }).service.parse('x trip please', TODAY), UnprocessableEntityException);
  });

  it('answers 502 when the API fails, without leaking its message', async () => {
    const { service } = fake(new Error('401 invalid x-api-key sk-ant-secret'));
    await assert.rejects(service.parse('a week in Rome', TODAY), (error: HttpException) => {
      assert.equal(error.getStatus(), 502);
      assert.ok(!error.message.includes('sk-ant'));
      return true;
    });
  });

  it('answers 503 without a client, and reports it is disabled', async () => {
    const service = new TripParserService(null);
    assert.equal(service.enabled, false);
    await assert.rejects(service.parse('a week in Rome', TODAY), ServiceUnavailableException);
  });

  it('validates the text', () => {
    const { service } = fake({});
    assert.equal(service.validate({ text: '  a week in Rome  ' }), 'a week in Rome');
    for (const body of [null, [], {}, { text: 5 }, { text: 'short' }, { text: 'x'.repeat(601) }]) {
      assert.throws(() => service.validate(body), BadRequestException);
    }
  });
});
