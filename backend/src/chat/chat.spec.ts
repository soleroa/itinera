import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { startApp } from '../e2e/harness';
import { ChatEvent, ChatService } from './chat.service';
import { ChatTools } from './chat.tools';
import type { ChatModel, ModelMessage, ModelReply } from './groq.client';

const flight = (totalPrice: number) => ({
  airline: 'Test Air',
  totalPrice,
  currency: 'USD',
  stops: 1,
  outboundDeparture: '2027-03-15T10:00:00-03:00',
  outboundArrival: '2027-03-16T06:00:00+01:00',
  link: 'https://flights.example/x',
});

const call = (name: string, args: unknown): ModelReply => ({
  content: null,
  toolCalls: [{ id: 't1', type: 'function', function: { name, arguments: JSON.stringify(args) } }],
});
const say = (content: string): ModelReply => ({ content, toolCalls: [] });

/** A model that answers with the given replies in order and records what it was sent. */
function scripted(replies: ModelReply[]) {
  const seen: ModelMessage[][] = [];
  const model: ChatModel = {
    complete: async (messages) => {
      seen.push(structuredClone(messages));
      return replies.shift() ?? say('done');
    },
  };
  return { model, seen };
}

type Input = { destination: string; departureDate: string; returnDate?: string };

async function run(replies: ModelReply[], execute: (input: Input) => Promise<unknown>) {
  const { model, seen } = scripted(replies);
  const searches: Input[] = [];
  const tools = new ChatTools({
    execute: async (input: Input) => {
      searches.push(input);
      return execute(input);
    },
  } as never);
  const events: ChatEvent[] = [];
  await new ChatService(model, tools).reply(
    [{ role: 'user', content: 'cheapest in Europe in March' }],
    (e) => events.push(e),
    undefined,
    '2026-12-17',
  );
  return { events, searches, seen };
}

const COMPARE = { origin: 'Buenos Aires', travelers: 1, nights: 10, region: 'europe', month: '2027-03' };

describe('chat', () => {
  it('compares every city once, then tries more dates for the three cheapest', async () => {
    const prices: Record<string, number> = { LIS: 900, MAD: 950, OPO: 1000 };
    const { events, searches } = await run([call('compare_destinations', COMPARE), say('Lisbon.')], async (input) => {
      if (input.destination === 'BCN') throw new Error('blocked');
      const base = prices[input.destination] ?? 1500;
      // Madrid turns out cheapest once another date is tried.
      const cheaper = input.destination === 'MAD' && input.departureDate === '2027-03-04';
      return { flights: [flight(cheaper ? 800 : base)] };
    });

    assert.equal(searches.length, 14 + 3 * 3);
    const card = events.find((e) => e.type === 'card');
    assert.ok(card?.type === 'card' && card.card.kind === 'comparison');
    assert.deepEqual(
      card.card.rows.slice(0, 2).map((r) => [r.city, r.price, r.departure, r.returnDate]),
      [
        ['Madrid', 800, '2027-03-04', '2027-03-14'],
        ['Lisbon', 900, '2027-03-15', '2027-03-25'],
      ],
    );
    assert.deepEqual(card.card.failed, ['Barcelona']);
    const last = events[events.length - 1];
    assert.ok(last?.type === 'message' && last.text === 'Lisbon.' && last.memo?.includes('Madrid'));
  });

  it('gives a bad tool call back to the model instead of searching', async () => {
    const { events, searches, seen } = await run(
      [call('search_flights', { origin: 'Buenos Aires', destination: 'Rome' }), say('When do you want to go?')],
      async () => ({ flights: [] }),
    );
    assert.equal(searches.length, 0);
    const answer = seen[1][seen[1].length - 1];
    assert.ok(answer?.role === 'tool' && answer.content.startsWith('Error: departure'));
    assert.deepEqual(events, [{ type: 'message', text: 'When do you want to go?' }]);
  });

  it('gives up when the model never stops calling tools', async () => {
    const { events } = await run(
      Array.from({ length: 10 }, () => call('nope', {})),
      async () => ({ flights: [] }),
    );
    assert.equal(events[events.length - 1]?.type, 'error');
  });

  it('streams JSON lines over HTTP and validates before streaming', async () => {
    const { model } = scripted([say('Where are you flying from?')]);
    const app = await startApp({ chat: model });
    try {
      assert.deepEqual((await app.call('GET', '/trips/chat')).body, { enabled: true });
      const res = await fetch(`${app.url}/trips/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: [{ role: 'user', content: 'hi' }] }),
      });
      assert.equal(res.headers.get('content-type'), 'application/x-ndjson; charset=utf-8');
      assert.deepEqual(JSON.parse((await res.text()).trim()), { type: 'message', text: 'Where are you flying from?' });
      assert.equal((await app.call('POST', '/trips/chat', { messages: [] })).status, 400);
    } finally {
      await app.close();
    }
  });

  it('is off without a model', async () => {
    const app = await startApp();
    try {
      assert.deepEqual((await app.call('GET', '/trips/chat')).body, { enabled: false });
      assert.equal((await app.call('POST', '/trips/chat', { messages: [] })).status, 503);
    } finally {
      await app.close();
    }
  });
});
