import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ItineraryPlanner, TripItineraries } from './ItineraryPlanner';
import { json, option, stay, stubFetch, trip } from '../test/fixtures';
import type { Itinerary, Place } from '../types';

const place = (name: string, rating = 4.6, ratingCount = 1200): Place => ({
  id: name,
  name,
  address: `${name} street`,
  lat: 0,
  lng: 0,
  rating,
  ratingCount,
});

const TOP = [
  'Cerro Catedral',
  'Isla Victoria',
  'Cerro Campanario',
  'Llao Llao',
  'Circuito Chico',
  'Bosque de Arrayanes',
  'Lago Gutierrez',
  'Cerro Otto',
  'Puerto Pañuelo',
  'Playa Bonita',
].map((n) => place(n));

const itinerary: Itinerary = {
  hotel: { ...place('Hotel Patagonia'), id: 'hotel' },
  unresolved: ['Atlantis'],
  days: [
    {
      day: 1,
      totalTravelMinutes: 55,
      warnings: ['Lago Gutierrez is far from the other places.'],
      stops: [
        {
          place: place('Cerro Catedral'),
          leg: {
            from: 'Hotel Patagonia',
            mode: 'TRANSIT',
            transitAvailable: true,
            minutes: 25,
            meters: 9000,
            steps: [{ mode: 'TRANSIT', line: '55', vehicle: 'Bus', from: 'Centro', to: 'Catedral', seconds: 1500 }],
          },
        },
        {
          place: place('Lago Gutierrez'),
          leg: { from: 'Cerro Catedral', mode: 'DRIVE', transitAvailable: false, minutes: 40, meters: 20000, steps: [] },
        },
      ],
    },
  ],
};

/** The backend: places by interest, an itinerary, and transfers. Records every POST body. */
function backend(routes: { suggest?: () => Response; itinerary?: () => Response; transfer?: () => Response } = {}) {
  const bodies: Array<{ path: string; body: any }> = [];
  const { fn } = stubFetch([]);
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input).replace('/trips', '');
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    bodies.push({ path, body });
    if (path === '/places/suggest') {
      if (routes.suggest) return routes.suggest();
      const interest = body.interest;
      if (interest === 'food') return json({ places: [place('Rawson Bistro'), place('Weak Cafe', 3.2, 10)] });
      return json({ places: TOP });
    }
    if (path === '/itinerary') return routes.itinerary?.() ?? json(itinerary);
    if (path === '/transfer') return routes.transfer?.() ?? fn(input, init);
    return new Response('nope', { status: 404 });
  });
  return bodies;
}

const renderPlanner = (props: Partial<React.ComponentProps<typeof ItineraryPlanner>> = {}) => {
  const onSave = vi.fn();
  const user = userEvent.setup();
  render(<ItineraryPlanner city="Bariloche" nights={3} hotel="Hotel Patagonia" onSave={onSave} {...props} />);
  return { user, onSave };
};

const chosen = () => screen.queryAllByRole('button', { name: /^Remove / }).map((b) => b.getAttribute('aria-label')!.slice(7));

describe('ItineraryPlanner: choosing places', () => {
  it('starts with the top-rated places, about two per day, and offers the rest', async () => {
    backend();
    renderPlanner();
    expect(screen.getByLabelText('Loading suggestions')).toBeInTheDocument();
    await waitFor(() => expect(chosen()).toHaveLength(6)); // 3 days → the minimum of 6
    expect(chosen()[0]).toBe('Cerro Catedral');
    expect(screen.getByRole('button', { name: 'Add Cerro Otto' })).toBeInTheDocument();
    expect(screen.getByText('6 places · 3 days')).toBeInTheDocument();
  });

  it('crossing out and adding recommendations or your own places', async () => {
    backend();
    const { user } = renderPlanner();
    await waitFor(() => expect(chosen()).toHaveLength(6));

    await user.click(screen.getByRole('button', { name: 'Remove Llao Llao' }));
    expect(chosen()).not.toContain('Llao Llao');
    expect(screen.getByRole('button', { name: 'Add Llao Llao' })).toBeInTheDocument(); // can be taken back

    await user.click(screen.getByRole('button', { name: 'Add Cerro Otto' }));
    expect(chosen()).toContain('Cerro Otto');

    await user.type(screen.getByLabelText('+ Add'), 'Mirador del Viejo{Enter}');
    expect(chosen()).toContain('Mirador del Viejo');
    await user.type(screen.getByLabelText('+ Add'), 'Mirador del Viejo{Enter}'); // a repeat is ignored
    expect(chosen().filter((n) => n === 'Mirador del Viejo')).toHaveLength(1);
    await user.type(screen.getByLabelText('+ Add'), '   {Enter}');
    expect(chosen().every((n) => n.trim())).toBe(true);
  });

  it('shows the recommendations of an interest, hiding the weakly rated ones', async () => {
    const calls = backend();
    const { user } = renderPlanner();
    await waitFor(() => expect(chosen()).toHaveLength(6));

    const interests = within(screen.getByRole('list', { name: 'Interests' }));
    await user.click(interests.getByRole('button', { name: 'Food' }));
    expect(await screen.findByRole('button', { name: 'Add Rawson Bistro' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add Weak Cafe' })).not.toBeInTheDocument();
    expect(calls.filter((c) => c.body?.interest === 'food')).toHaveLength(1);

    await user.click(interests.getByRole('button', { name: 'Top rated' }));
    await user.click(interests.getByRole('button', { name: 'Food' }));
    expect(calls.filter((c) => c.body?.interest === 'food')).toHaveLength(1); // cached

    await user.click(screen.getByRole('button', { name: 'Add Rawson Bistro' }));
    expect(chosen()).toContain('Rawson Bistro');
  });

  it('says so when an interest finds nothing new', async () => {
    backend({ suggest: () => json({ places: TOP }) });
    const { user } = renderPlanner({ nights: 1 }); // 1 day → 6 picks; the other 4 stay on offer
    await waitFor(() => expect(chosen()).toHaveLength(6));
    for (const name of ['Lago Gutierrez', 'Cerro Otto', 'Puerto Pañuelo', 'Playa Bonita']) {
      await user.click(screen.getByRole('button', { name: `Add ${name}` }));
    }
    expect(screen.getByText('You added all our recommendations.')).toBeInTheDocument();
  });

  it('still works by hand when the suggestions cannot be loaded', async () => {
    backend({ suggest: () => json({ message: 'Missing GOOGLE_MAPS_API_KEY' }, 500) });
    const { user } = renderPlanner();
    expect(await screen.findByText(/couldn't load suggestions/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /build itinerary/i })).toBeDisabled();
    await user.type(screen.getByLabelText('+ Add'), 'Cerro Campanario{Enter}');
    expect(screen.getByRole('button', { name: /build itinerary/i })).toBeEnabled();
  });
});

describe('ItineraryPlanner: building the itinerary', () => {
  it('sends the places, hotel and days, then shows each day with its legs and warnings', async () => {
    const calls = backend();
    const { user } = renderPlanner();
    await waitFor(() => expect(chosen()).toHaveLength(6));

    await user.click(screen.getByRole('button', { name: /build itinerary/i }));
    expect(await screen.findByRole('heading', { name: 'Your itinerary.' })).toBeInTheDocument();

    const sent = calls.find((c) => c.path === '/itinerary')!.body;
    expect(sent).toMatchObject({ destination: 'Bariloche', hotel: 'Hotel Patagonia', days: 3 });
    expect(sent.places).toHaveLength(6);

    expect(screen.getByText('We couldn\'t find: Atlantis.')).toBeInTheDocument();
    expect(screen.getByText('Start')).toBeInTheDocument();
    expect(screen.getByText('Cerro Catedral')).toBeInTheDocument();
    expect(screen.getByText('25 min')).toBeInTheDocument();
    expect(screen.getByText('Public transport')).toBeInTheDocument();
    expect(screen.getByText(/Bus 55/)).toBeInTheDocument();
    expect(screen.getByText('40 min')).toBeInTheDocument();
    expect(screen.getByText('Long leg')).toBeInTheDocument(); // over 30 minutes
    expect(screen.getByText('No public transport data for this leg.')).toBeInTheDocument();
    expect(screen.getByText(/Lago Gutierrez is far from the other places/)).toBeInTheDocument();
    expect(screen.getByText(/55 min moving/)).toBeInTheDocument();
  });

  it('shows the error and keeps the places when it fails, and lets you go back to edit', async () => {
    let fail = true;
    backend({ itinerary: () => (fail ? json({ message: 'Could not locate the hotel "Hotel Patagonia".' }, 400) : json(itinerary)) });
    const { user } = renderPlanner();
    await waitFor(() => expect(chosen()).toHaveLength(6));

    await user.click(screen.getByRole('button', { name: /build itinerary/i }));
    expect(await screen.findByText('Could not locate the hotel "Hotel Patagonia".')).toBeInTheDocument();
    expect(chosen()).toHaveLength(6);

    fail = false;
    await user.click(screen.getByRole('button', { name: /build itinerary/i }));
    await screen.findByRole('heading', { name: 'Your itinerary.' });
    await user.click(screen.getByRole('button', { name: /edit places/i }));
    expect(screen.getByRole('heading', { name: 'What do you want to see?' })).toBeInTheDocument();
    expect(chosen()).toHaveLength(6);
  });
});

describe('ItineraryPlanner: saving the work', () => {
  it('reports the chosen places once the suggestions are in, and again on every change', async () => {
    backend();
    const { user, onSave } = renderPlanner();
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.calls[0][0].places).toHaveLength(6);
    expect(onSave.mock.calls[0][0].itinerary).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Remove Llao Llao' }));
    expect(onSave.mock.lastCall![0].places).not.toContain('Llao Llao');
  });

  it('restores a saved trip as it was: own places kept, nothing saved until something changes', async () => {
    backend();
    const { user, onSave } = renderPlanner({ saved: { places: ['My secret beach'], itinerary: null } });
    expect(chosen()).toEqual(['My secret beach']);
    await screen.findByRole('button', { name: 'Add Cerro Catedral' }); // suggestions only feed the ideas
    expect(chosen()).toEqual(['My secret beach']);
    expect(onSave).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Add Cerro Catedral' }));
    expect(onSave).toHaveBeenCalledWith({ places: ['My secret beach', 'Cerro Catedral'], itinerary: null });
  });

  it('restores a built itinerary directly', async () => {
    backend();
    renderPlanner({ saved: { places: ['Cerro Catedral'], itinerary } });
    expect(screen.getByRole('heading', { name: 'Your itinerary.' })).toBeInTheDocument();
  });
});

describe('TripItineraries: several cities', () => {
  const multi = {
    ...trip,
    stops: [
      { city: 'Rome', nights: 4 },
      { city: 'Florence', nights: 3 },
    ],
  };
  const multiOption = { ...option, accommodations: [stay, { ...stay, name: 'Hotel Arno' }] };

  it('plans each city from its own stay, with the way between them', async () => {
    const calls = backend({
      transfer: () =>
        json({
          from: 'Rome',
          to: 'Florence',
          leg: { from: 'Rome', mode: 'TRANSIT', transitAvailable: true, minutes: 95, meters: 270000, steps: [] },
        }),
    });
    render(<TripItineraries trip={multi} option={multiOption} />);

    expect(screen.getByText('Stop 1 of 2 · 4 nights')).toBeInTheDocument();
    expect(screen.getByText('Stop 2 of 2 · 3 nights')).toBeInTheDocument();
    expect(await screen.findByText('1 h 35 min')).toBeInTheDocument();
    expect(screen.getByText('Transfers are not included in your budget.')).toBeInTheDocument();
    expect(calls.find((c) => c.path === '/transfer')!.body).toEqual({ from: 'Rome', to: 'Florence' });
    const suggested = calls.filter((c) => c.path === '/places/suggest').map((c) => c.body.destination);
    expect(suggested.sort()).toEqual(['Florence', 'Rome']);
  });

  it('says so when the transfer cannot be looked up or has no route', async () => {
    backend({ transfer: () => json({}, 500) });
    const { unmount } = render(<TripItineraries trip={multi} option={multiOption} />);
    expect(await screen.findByText("We couldn't look up this transfer.")).toBeInTheDocument();
    unmount();

    backend({ transfer: () => json({ from: 'Rome', to: 'Florence', leg: null }) });
    render(<TripItineraries trip={multi} option={multiOption} />);
    expect(await screen.findByText('No route found between these cities.')).toBeInTheDocument();
  });
});
