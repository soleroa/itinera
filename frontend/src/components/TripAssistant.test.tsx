import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { TripAssistant } from './TripAssistant';
import { json, stubFetch } from '../test/fixtures';
import type { ParsedTrip } from '../types';

const understood: ParsedTrip = {
  scope: 'full',
  origin: 'Buenos Aires',
  stops: [{ city: 'Rome', nights: null }],
  departure: '2099-05-10',
  returnDate: '2099-05-17',
  travelers: 2,
  maxBudgetUsd: 4000,
  note: 'We picked Rome for Italy.',
};

/** A server where describing a trip is on (or off) and parsing answers with `parse`. */
function server(enabled: boolean, parse: () => Response = () => json({ trip: understood })) {
  const { fn, calls } = stubFetch([
    [(_u, i) => !i?.method, () => json({ enabled })],
    [(_u, i) => i?.method === 'POST', parse],
  ]);
  vi.stubGlobal('fetch', fn);
  return calls;
}

const setup = async () => {
  const onParsed = vi.fn();
  const user = userEvent.setup();
  render(<TripAssistant onParsed={onParsed} />);
  return { onParsed, user };
};

describe('TripAssistant', () => {
  it('is not shown when the server cannot read trips', async () => {
    server(false);
    await setup();
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByRole('form', { name: 'Describe your trip' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Or just tell us')).not.toBeInTheDocument();
  });

  it('hands over what was understood and shows the note', async () => {
    const calls = server(true);
    const { user, onParsed } = await setup();
    await user.type(await screen.findByLabelText('Or just tell us'), 'A week in Italy in May for two');
    await user.click(screen.getByRole('button', { name: /fill the form/i }));

    expect(await screen.findByText('We picked Rome for Italy.')).toBeInTheDocument();
    expect(onParsed).toHaveBeenCalledWith(understood);
    expect(JSON.parse(String(calls.find((c) => c.init?.method === 'POST')!.init?.body))).toEqual({ text: 'A week in Italy in May for two' });
  });

  it('waits for enough words before it enables the button', async () => {
    server(true);
    const { user } = await setup();
    const button = await screen.findByRole('button', { name: /fill the form/i });
    expect(button).toBeDisabled();
    await user.type(screen.getByLabelText('Or just tell us'), 'Rome');
    expect(button).toBeDisabled();
    await user.type(screen.getByLabelText('Or just tell us'), ' in May for two');
    expect(button).toBeEnabled();
  });

  it('shows the reason when it cannot read a trip, and leaves the form alone', async () => {
    server(true, () => json({ message: "We couldn't read a trip from that." }, 422));
    const { user, onParsed } = await setup();
    await user.type(await screen.findByLabelText('Or just tell us'), 'what is the weather like');
    await user.click(screen.getByRole('button', { name: /fill the form/i }));
    expect(await screen.findByText("We couldn't read a trip from that.")).toBeInTheDocument();
    expect(onParsed).not.toHaveBeenCalled();
  });
});
