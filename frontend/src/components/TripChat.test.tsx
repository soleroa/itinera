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

  it('shows the stays asked for, and says when only the closest results were found', async () => {
    const card = (matched: boolean) => ({
      type: 'card',
      card: {
        kind: 'stays',
        place: 'Lisbon, Portugal',
        checkIn: '2027-03-10',
        checkOut: '2027-03-14',
        travelers: 2,
        query: 'Hotel Avenida Palace',
        matched,
        stays: [{ name: 'Avenida Palace Hotel', type: 'hotel', rating: 4.4, totalPrice: 700, pricePerNight: 175, link: 'https://hotel.example' }],
      },
    });
    for (const matched of [true, false]) {
      const events = [card(matched), { type: 'message', text: 'Listo.' }];
      vi.stubGlobal(
        'fetch',
        vi.fn(async (_url: string, init?: RequestInit) =>
          init?.method === 'POST' ? new Response(events.map((e) => JSON.stringify(e)).join('\n') + '\n') : Response.json({ enabled: true }),
        ),
      );
      const user = userEvent.setup();
      const { unmount } = render(<Harness onPlan={vi.fn()} />);
      await user.type(screen.getByLabelText('Your message'), 'quiero el Avenida Palace{Enter}');

      expect(await screen.findByText('Avenida Palace Hotel')).toBeTruthy();
      expect(screen.getByText('$700')).toBeTruthy();
      expect(screen.getByRole('link', { name: 'View' }).getAttribute('href')).toBe('https://hotel.example');
      expect(screen.queryByText(/No property is named/) !== null).toBe(!matched);
      unmount();
    }
  });
});
