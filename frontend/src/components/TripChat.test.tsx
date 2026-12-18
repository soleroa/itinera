import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useChat } from '../lib/use-chat';
import { TripChat } from './TripChat';

const EVENTS = [
  { type: 'status', text: 'Comparing Lisbon (1 of 14)…' },
  {
    type: 'card',
    card: {
      kind: 'comparison',
      origin: 'Buenos Aires',
      nights: 10,
      travelers: 1,
      rows: [{ city: 'Lisbon', place: 'Lisbon, Portugal', price: 1051, departure: '2027-03-10', returnDate: '2027-03-20', airline: 'TAP', stops: 1, link: 'https://x.example' }],
      failed: ['Barcelona'],
    },
  },
  { type: 'message', text: 'Lisbon is the cheapest of those searched.', memo: 'Lisbon 1051' },
];

/** The answer as the server streams it, cut in the middle of a line. */
function answer() {
  const text = EVENTS.map((e) => JSON.stringify(e)).join('\n') + '\n';
  const cut = Math.floor(text.length / 2);
  const body = new ReadableStream({
    start(controller) {
      for (const part of [text.slice(0, cut), text.slice(cut)]) controller.enqueue(new TextEncoder().encode(part));
      controller.close();
    },
  });
  return new Response(body);
}

function Harness({ onPlan }: { onPlan: (trip: unknown) => void }) {
  return <TripChat chat={useChat()} onPlan={onPlan} />;
}

afterEach(() => vi.unstubAllGlobals());

describe('TripChat', () => {
  it('shows the results and reply, carries a result into the planner and sends the history back', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) =>
      init?.method === 'POST' ? answer() : Response.json({ enabled: true }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const onPlan = vi.fn();
    const user = userEvent.setup();
    render(<Harness onPlan={onPlan} />);

    await user.type(screen.getByLabelText('Your message'), 'cheapest in Europe{Enter}');
    expect(await screen.findByText('Lisbon is the cheapest of those searched.')).toBeTruthy();
    expect(screen.getByText('$1,051')).toBeTruthy();
    expect(screen.getByText(/Could not search: Barcelona/)).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Plan this trip' }));
    expect(onPlan).toHaveBeenCalledWith(
      expect.objectContaining({ origin: 'Buenos Aires', departure: '2027-03-10', stops: [{ city: 'Lisbon, Portugal', nights: 10 }] }),
    );

    await user.type(screen.getByLabelText('Your message'), 'and Porto?{Enter}');
    const posts = fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST');
    expect(JSON.parse(String(posts[1][1]!.body)).messages).toEqual([
      { role: 'user', content: 'cheapest in Europe' },
      { role: 'assistant', content: 'Lisbon is the cheapest of those searched.', memo: 'Lisbon 1051' },
      { role: 'user', content: 'and Porto?' },
    ]);
  });
});
