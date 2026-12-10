import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { FlightsTool } from './flights.tool';

const result = (price: number | null, airline: string, stops = 0, hour = 8) => ({
  legs: [
    {
      airline,
      departure_datetime: new Date(Date.UTC(2027, 4, 10, hour)),
      arrival_datetime: new Date(Date.UTC(2027, 4, 10, hour + 2)),
    },
  ],
  price,
  currency: 'USD',
  duration: 120,
  stops,
  primary_airline_name: airline,
  booking_token: null,
});

/** A FlightsTool whose Google Flights search answers from `answers`, in call order. */
function tool(answers: unknown[][]) {
  const flights = new FlightsTool();
  const searched: Array<{ origins: string[]; destinations: string[]; date: string; returnDate: unknown }> = [];
  (flights as any).search = async (origins: string[], destinations: string[], date: string, returnDate: unknown) => {
    searched.push({ origins, destinations, date, returnDate });
    return answers.shift();
  };
  return { flights, searched };
}

const trip = { origin: 'Rosario', destination: 'Rome', departureDate: '2027-05-10', returnDate: '2027-05-20' };

describe('FlightsTool: round trip', () => {
  it('searches one round trip and offers no separate returns', async () => {
    const { flights, searched } = tool([[[result(400, 'A'), { ...result(500, 'A'), price: 900 }]]]);
    const { flights: found } = await flights.execute(trip);
    assert.equal(searched.length, 1);
    assert.equal(found[0].totalPrice, 900);
    assert.equal(found[0].returns, undefined);
  });
});

describe('FlightsTool: several cities (fly into one, out of another)', () => {
  const openJaw = { ...trip, returnFrom: 'Venice' };

  it('searches the two ways apart, from the last city on the way back', async () => {
    const { flights, searched } = tool([[result(500, 'Out')], [result(300, 'Back')]]);
    await flights.execute(openJaw);
    assert.deepEqual(searched.map((s) => [s.origins, s.destinations, s.date]), [
      [['ROS'], ['FCO', 'CIA'], '2027-05-10'],
      [['VCE'], ['ROS'], '2027-05-20'],
    ]);
  });

  it('prices each outbound with the cheapest return and lists the other returns, cheapest first', async () => {
    const { flights } = tool([
      [result(500, 'Out A'), result(650, 'Out B')],
      [result(420, 'Back late', 1, 20), result(300, 'Back cheap'), result(null, 'No price'), result(360, 'Back mid')],
    ]);
    const { flights: found } = await flights.execute(openJaw);

    assert.equal(found.length, 2);
    assert.equal(found[0].outboundPrice, 500);
    assert.equal(found[0].totalPrice, 800); // 500 + the cheapest return, 300
    assert.equal(found[0].returnFlight?.airline, 'Back cheap');
    assert.deepEqual(found[0].returns?.map((r) => r.price), [300, 360, 420]); // unpriced one dropped
    assert.equal(found[1].totalPrice, 950);
    assert.equal(found[1].returns, found[0].returns, 'the way back does not depend on the way out');
  });

  it('keeps the schedule of each return', async () => {
    const { flights } = tool([[result(500, 'Out')], [result(300, 'Back', 1, 20)]]);
    const [flight] = (await flights.execute(openJaw)).flights;
    assert.equal(flight.returnFlight?.stops, 1);
    assert.equal(flight.returnFlight?.departure, '2027-05-10T20:00:00.000Z');
    assert.equal(flight.returnFlight?.arrival, '2027-05-10T22:00:00.000Z');
  });

  it('caps the returns offered at five', async () => {
    const back = Array.from({ length: 9 }, (_, i) => result(300 + i * 10, `Back ${i}`));
    const { flights } = tool([[result(500, 'Out')], back]);
    const [flight] = (await flights.execute(openJaw)).flights;
    assert.equal(flight.returns?.length, 5);
  });

  it('fails clearly when a way has no results or no price', async () => {
    await assert.rejects(tool([[result(500, 'Out')], []]).flights.execute(openJaw), /returned no results/);
    await assert.rejects(tool([[], [result(300, 'Back')]]).flights.execute(openJaw), /returned no results/);
    await assert.rejects(
      tool([[result(500, 'Out')], [result(null, 'No price')]]).flights.execute(openJaw),
      /no priced return flights/,
    );
  });
});
