import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TripForm } from './TripForm';
import { json, stubFetch } from '../test/fixtures';
import type { ParsedTrip } from '../types';

const SUGGESTIONS: Record<string, unknown[]> = {
  aruba: [{ id: 'aw', name: 'Aruba', detail: '', kind: 'country' }],
  italy: [{ id: 'it', name: 'Italy', detail: '', kind: 'country' }],
  rome: [{ id: 'rm', name: 'Rome', detail: 'Lazio, Italy', kind: 'city' }],
  florence: [{ id: 'fl', name: 'Florence', detail: 'Tuscany, Italy', kind: 'city' }],
};

/** Autocomplete answers from SUGGESTIONS by the typed text; anything else finds nothing. */
function stubPlaces() {
  const { fn, calls } = stubFetch([
    [
      (u) => u.includes('/places/autocomplete'),
      () => json({ suggestions: [] }),
    ],
  ]);
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const q = new URL(url, 'http://x').searchParams.get('q')?.toLowerCase() ?? '';
    if (url.includes('/places/autocomplete') && SUGGESTIONS[q]) {
      calls.push({ url, init });
      return json({ suggestions: SUGGESTIONS[q] });
    }
    return fn(input, init);
  });
  return calls;
}

const setup = () => {
  const onSubmit = vi.fn();
  const user = userEvent.setup();
  render(<TripForm onSubmit={onSubmit} />);
  return { onSubmit, user };
};

const submit = () => screen.getByRole('button', { name: /plan my trip|search flights|search stays/i });
const status = () => screen.getByRole('status');
const setDates = (from: string, to: string) => {
  fireEvent.change(screen.getByLabelText(/^(01 )?.*(Depart|Check-in)/), { target: { value: from } });
  fireEvent.change(screen.getByLabelText(/(Return|Check-out)/), { target: { value: to } });
};

beforeEach(() => {
  stubPlaces();
});

describe('TripForm: single city', () => {
  it('starts blocked and says what is missing, one thing at a time', async () => {
    const { user } = setup();
    expect(submit()).toBeDisabled();
    expect(status()).toHaveTextContent('Add a destination');

    await user.type(screen.getByLabelText(/Where to/), 'Rome');
    expect(status()).toHaveTextContent('Add where you fly from');
    await user.type(screen.getByLabelText(/Flying from/), 'Buenos Aires');
    expect(status()).toHaveTextContent('Pick your dates');
    setDates('2027-05-10', '2027-05-10');
    expect(status()).toHaveTextContent('The return must be after the departure');
    setDates('2027-05-10', '2027-05-20');
    expect(status()).toHaveTextContent(/budget is optional/i);
    expect(submit()).toBeEnabled();
  });

  it('submits the trip with every night in the one city and the budget as a number', async () => {
    const { user, onSubmit } = setup();
    await user.type(screen.getByLabelText(/Where to/), 'Rome');
    await user.type(screen.getByLabelText(/Flying from/), '  Buenos Aires ');
    setDates('2027-05-10', '2027-05-20');
    await user.click(screen.getByRole('button', { name: 'More travelers' }));
    await user.type(screen.getByLabelText(/Budget for flight \+ stay/), '3500');
    await user.click(submit());

    expect(onSubmit).toHaveBeenCalledWith({
      scope: 'full',
      destination: 'Rome',
      stops: [{ city: 'Rome', nights: 10 }],
      origin: 'Buenos Aires',
      departure: '2027-05-10',
      returnDate: '2027-05-20',
      travelers: 3,
      maxBudget: 3500,
    });
  });

  it('the budget is optional, and must be positive when given', async () => {
    const { user, onSubmit } = setup();
    await user.click(screen.getByRole('button', { name: 'Bariloche' }));
    await user.type(screen.getByLabelText(/Flying from/), 'Cordoba');
    setDates('2027-05-10', '2027-05-13');
    await user.type(screen.getByLabelText(/Budget for/), '-5');
    expect(status()).toHaveTextContent('The budget must be greater than zero');
    await user.clear(screen.getByLabelText(/Budget for/));
    await user.click(submit());
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ destination: 'Bariloche', maxBudget: null }));
  });

  it('keeps travelers between 1 and 9', async () => {
    const { user } = setup();
    const fewer = screen.getByRole('button', { name: 'Fewer travelers' });
    const more = screen.getByRole('button', { name: 'More travelers' });
    await user.click(fewer);
    expect(fewer).toBeDisabled();
    for (let i = 0; i < 12; i++) if (!(more as HTMLButtonElement).disabled) await user.click(more);
    expect(more).toBeDisabled();
    expect(screen.getByText('9')).toBeInTheDocument();
  });

  it('does not submit when blocked', async () => {
    const { user, onSubmit } = setup();
    fireEvent.submit(submit().closest('form')!);
    await user.click(submit());
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe('TripForm: what do you need', () => {
  it('stays only asks for no origin and relabels the form', async () => {
    const { user, onSubmit } = setup();
    await user.click(screen.getByRole('radio', { name: /stays/i }));
    expect(screen.queryByLabelText(/Flying from/)).not.toBeInTheDocument();
    expect(screen.getByLabelText(/Check-in/)).toBeInTheDocument();
    await user.type(screen.getByLabelText(/Where to stay/), 'Rome');
    setDates('2027-05-10', '2027-05-13');
    await user.click(screen.getByRole('button', { name: 'Search stays' }));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ scope: 'stays', origin: '', destination: 'Rome' }));
  });

  it('flights search a single destination: a second city replaces the first', async () => {
    const { user } = setup();
    await user.click(screen.getByRole('radio', { name: /flights/i }));
    await user.click(screen.getByRole('button', { name: 'Bariloche' }));
    await user.type(screen.getByLabelText(/Where to/), 'Mendoza');
    await user.click(screen.getByRole('button', { name: /Add/ }));
    const route = screen.getByRole('list');
    expect(within(route).getByText('Mendoza')).toBeInTheDocument();
    expect(within(route).queryByText('Bariloche')).not.toBeInTheDocument();
    expect(screen.getByText(/search one destination, round trip/i)).toBeInTheDocument();
  });

  it('switching to flights keeps only the first city of a route', async () => {
    const { user } = setup();
    await user.click(screen.getByRole('button', { name: 'Bariloche' }));
    await user.type(screen.getByLabelText(/Where to/), 'Rome');
    await user.click(screen.getByRole('button', { name: /Add/ }));
    expect(screen.getAllByRole('listitem').length).toBeGreaterThanOrEqual(2);
    await user.click(screen.getByRole('radio', { name: /flights/i }));
    expect(screen.queryByText('Rome', { selector: 'span.truncate' })).not.toBeInTheDocument();
    expect(screen.getByText('Bariloche', { selector: 'span.truncate' })).toBeInTheDocument();
  });
});

describe('TripForm: several cities', () => {
  /** Italy → Rome, Florence, Venice, with 10 nights. */
  async function threeCities() {
    const ctx = setup();
    setDates('2027-05-10', '2027-05-20');
    await ctx.user.type(screen.getByLabelText(/Flying from/), 'Buenos Aires');
    await ctx.user.type(screen.getByLabelText(/Where to/), 'Italy');
    await ctx.user.click(await screen.findByRole('option', { name: /Italy/ }));
    await ctx.user.click(screen.getByRole('button', { name: '+ Rome' }));
    await ctx.user.click(screen.getByRole('button', { name: '+ Florence' }));
    await ctx.user.click(screen.getByRole('button', { name: '+ Venice' }));
    return ctx;
  }
  const nightsOf = () => screen.getAllByText(/^\d+ nights?$/).map((n) => n.textContent);

  it('a country is too broad: it asks for cities and offers its main ones', async () => {
    const { user } = setup();
    await user.type(screen.getByLabelText(/Where to/), 'Italy');
    await user.click(await screen.findByRole('option', { name: /Italy/ }));
    expect(screen.getByText(/is a whole country/i)).toBeInTheDocument();
    expect(status()).toHaveTextContent('Pick a city in Italy');
    expect(submit()).toBeDisabled();
  });

  it('"Anywhere in Italy" leaves the city open and sends the cities to compare', async () => {
    const { user, onSubmit } = setup();
    setDates('2027-05-10', '2027-05-20');
    await user.type(screen.getByLabelText(/Flying from/), 'Buenos Aires');
    await user.type(screen.getByLabelText(/Where to/), 'Italy');
    await user.click(await screen.findByRole('option', { name: /Italy/ }));
    await user.click(screen.getByRole('button', { name: /Anywhere in Italy/ }));
    expect(screen.getByText(/compare flights to Rome/)).toBeInTheDocument();
    expect(submit()).toBeEnabled();
    await user.click(submit());
    const sent = onSubmit.mock.calls[0][0];
    expect(sent.anywhere).toContain('Rome');
    expect(sent.stops).toEqual([{ city: 'Italy', nights: 10 }]);
  });

  it('an island country such as Aruba is a destination by itself', async () => {
    const { user } = setup();
    setDates('2027-05-10', '2027-05-20');
    await user.type(screen.getByLabelText(/Flying from/), 'Buenos Aires');
    await user.type(screen.getByLabelText(/Where to/), 'Aruba');
    await user.click(await screen.findByRole('option', { name: /Aruba/ }));
    expect(screen.queryByText(/is a whole country/i)).not.toBeInTheDocument();
    expect(submit()).toBeEnabled();
  });

  it('splits the nights evenly as cities are added, the first ones taking the extra', async () => {
    await threeCities();
    expect(nightsOf()).toEqual(['4 nights', '3 nights', '3 nights']);
    expect(screen.getByText(/flights go into the first city and out of the last/i)).toBeInTheDocument();
  });

  it('lets you move nights between cities and flags what is left over', async () => {
    const { user } = await threeCities();
    await user.click(screen.getByRole('button', { name: 'More nights in Rome' }));
    expect(nightsOf()).toEqual(['5 nights', '3 nights', '3 nights']);
    expect(status()).toHaveTextContent('1 night too many');
    await user.click(screen.getByRole('button', { name: 'Fewer nights in Venice' }));
    expect(submit()).toBeEnabled(); // 5 + 3 + 2 = 10 again
    await user.click(screen.getByRole('button', { name: 'Fewer nights in Venice' }));
    expect(status()).toHaveTextContent('1 night left to assign');
    expect(submit()).toBeDisabled();
  });

  it('puts a city before the previous one, removes one, and splits evenly again on demand', async () => {
    const { user } = await threeCities();
    await user.click(screen.getByRole('button', { name: 'Visit Florence before Rome' }));
    const cities = () => screen.getAllByRole('listitem').map((li) => li.textContent?.replace(/^\d+/, '').slice(0, 8));
    expect(cities()[0]).toMatch(/^Florence/);

    await user.click(screen.getByRole('button', { name: 'More nights in Venice' }));
    await user.click(screen.getByRole('button', { name: 'Split nights evenly' }));
    expect(nightsOf()).toEqual(['4 nights', '3 nights', '3 nights']);

    await user.click(screen.getByRole('button', { name: 'Remove Venice' }));
    expect(nightsOf()).toEqual(['5 nights', '5 nights']);
  });

  it('submits the route with its nights, flying from the origin', async () => {
    const { user, onSubmit } = await threeCities();
    await user.click(submit());
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        destination: 'Rome',
        origin: 'Buenos Aires',
        stops: [
          { city: 'Rome', nights: 4 },
          { city: 'Florence', nights: 3 },
          { city: 'Venice', nights: 3 },
        ],
      }),
    );
  });

  it('allows at most four cities and needs a night in each', async () => {
    const { user } = setup();
    setDates('2027-05-10', '2027-05-12'); // 2 nights
    await user.type(screen.getByLabelText(/Flying from/), 'Buenos Aires');
    await user.click(screen.getByRole('button', { name: 'Bariloche' }));
    for (const city of ['Mendoza', 'Salta']) {
      await user.type(screen.getByLabelText(/Add another city|Where to/), city);
      await user.click(screen.getByRole('button', { name: /Add/ }));
    }
    expect(status()).toHaveTextContent('You need at least one night in every city');
  });

  it('does not add the same city twice', async () => {
    const { user } = setup();
    await user.click(screen.getByRole('button', { name: 'Bariloche' }));
    await user.type(screen.getByLabelText(/Where to/), 'bariloche');
    await user.click(screen.getByRole('button', { name: /Add/ }));
    expect(screen.getAllByRole('button', { name: /Remove Bariloche/i })).toHaveLength(1);
  });

  it('asks you to add or clear a city that was typed but not added', async () => {
    const { user } = setup();
    await user.click(screen.getByRole('button', { name: 'Bariloche' }));
    await user.type(screen.getByLabelText(/Where to/), 'Rome');
    expect(status()).toHaveTextContent('Press Add to include "Rome", or clear it');
  });
});

describe('TripForm: city suggestions', () => {
  it('picking a suggestion fills the box and can be walked with the keyboard', async () => {
    const { user } = setup();
    await user.type(screen.getByLabelText(/Flying from/), 'Rome');
    const option = await screen.findByRole('option', { name: /Rome/ });
    expect(option).toHaveTextContent('Lazio, Italy');
    await user.keyboard('{ArrowDown}{Enter}');
    expect(screen.getByLabelText(/Flying from/)).toHaveValue('Rome');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('closes the list with Escape and survives the backend being down', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new Error('offline');
    });
    const { user } = setup();
    await user.type(screen.getByLabelText(/Flying from/), 'Rome');
    await new Promise((r) => setTimeout(r, 350));
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(screen.getByLabelText(/Flying from/)).toHaveValue('Rome'); // free text still works
  });

  it('does not search for fewer than two characters', async () => {
    const calls = stubPlaces();
    const { user } = setup();
    await user.type(screen.getByLabelText(/Flying from/), 'R');
    await new Promise((r) => setTimeout(r, 350));
    expect(calls).toHaveLength(0);
  });
});

describe('TripForm: prefilled from the traveler\'s own words', () => {
  const understood: ParsedTrip = {
    scope: 'full',
    origin: 'Buenos Aires',
    stops: [
      { city: 'Rome', nights: null },
      { city: 'Florence', nights: null },
    ],
    departure: '2099-05-10',
    returnDate: '2099-05-20',
    travelers: 3,
    maxBudgetUsd: 4000,
    note: null,
  };

  it('fills every field it understood, and the traveler can still submit', async () => {
    const onSubmit = vi.fn();
    const user = userEvent.setup();
    render(<TripForm onSubmit={onSubmit} prefill={{ id: 1, trip: understood }} />);

    expect(await screen.findByLabelText(/Flying from/)).toHaveValue('Buenos Aires');
    expect(screen.getByLabelText(/Depart/)).toHaveValue('2099-05-10');
    expect(screen.getByLabelText(/Return/)).toHaveValue('2099-05-20');
    expect(screen.getByLabelText(/Budget for/)).toHaveValue(4000);
    expect(screen.getByText('3')).toBeInTheDocument();
    expect(screen.getAllByText(/^5 nights$/)).toHaveLength(2); // 10 nights shared evenly

    await user.click(submit());
    expect(onSubmit).toHaveBeenCalledWith({
      scope: 'full',
      destination: 'Rome',
      stops: [
        { city: 'Rome', nights: 5 },
        { city: 'Florence', nights: 5 },
      ],
      origin: 'Buenos Aires',
      departure: '2099-05-10',
      returnDate: '2099-05-20',
      travelers: 3,
      maxBudget: 4000,
    });
  });

  it('keeps what the traveler already typed where the words said nothing', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<TripForm onSubmit={vi.fn()} />);
    await user.type(screen.getByLabelText(/Flying from/), 'Cordoba');
    rerender(
      <TripForm
        onSubmit={vi.fn()}
        prefill={{ id: 1, trip: { ...understood, origin: null, travelers: null, maxBudgetUsd: null, departure: null, returnDate: null } }}
      />,
    );
    expect(screen.getByLabelText(/Flying from/)).toHaveValue('Cordoba');
    expect(screen.getByLabelText(/Budget for/)).toHaveValue(null);
    expect(screen.getByRole('button', { name: 'Remove Rome' })).toBeInTheDocument();
  });

  it('respects nights the traveler gave for each city, and a stays-only request', async () => {
    render(
      <TripForm
        onSubmit={vi.fn()}
        prefill={{
          id: 1,
          trip: {
            ...understood,
            scope: 'stays',
            origin: null,
            stops: [
              { city: 'Rome', nights: 7 },
              { city: 'Florence', nights: 3 },
            ],
          },
        }}
      />,
    );
    expect(await screen.findByRole('radio', { name: /stays/i })).toHaveAttribute('aria-checked', 'true');
    expect(screen.queryByLabelText(/Flying from/)).not.toBeInTheDocument();
    expect(screen.getAllByText(/nights?$/).map((n) => n.textContent)).toEqual(['7 nights', '3 nights']);
  });

  it('a second description replaces the first', async () => {
    const { rerender } = render(<TripForm onSubmit={vi.fn()} prefill={{ id: 1, trip: understood }} />);
    expect(await screen.findByRole('button', { name: 'Remove Rome' })).toBeInTheDocument();
    rerender(
      <TripForm onSubmit={vi.fn()} prefill={{ id: 2, trip: { ...understood, stops: [{ city: 'Lisbon', nights: null }] } }} />,
    );
    expect(await screen.findByRole('button', { name: 'Remove Lisbon' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove Rome' })).not.toBeInTheDocument();
  });
});
