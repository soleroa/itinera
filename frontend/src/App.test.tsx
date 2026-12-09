import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import App from './App';
import { json, option, stubFetch, trip, UUID } from './test/fixtures';

const shared = { trip: { ...trip, scope: 'stays' as const }, option, plan: [{ places: null, itinerary: null }] };

describe('App: opening a share link', () => {
  it('shows the shared trip read-only, and saves a copy only when asked', async () => {
    const user = userEvent.setup();
    window.history.replaceState(null, '', `/?t=${UUID}`);
    const { fn, calls } = stubFetch([
      [(u, i) => u.endsWith(`/trips/saved/${UUID}`) && !i?.method, () => json(shared)],
      [(_u, i) => i?.method === 'POST', () => json({ id: 'new-id', editKey: 'k' })],
    ]);
    vi.stubGlobal('fetch', fn);

    render(<App />);
    expect(screen.getByText(/opening the shared trip/i)).toBeInTheDocument();
    expect(await screen.findByText(/a trip shared with you/i)).toBeInTheDocument();
    expect(localStorage.getItem('itinera.savedTrips.v1')).toBeNull();
    expect(calls.some((c) => c.init?.method === 'POST')).toBe(false);

    await user.click(screen.getByRole('button', { name: 'Save to My trips' }));
    expect(await screen.findByRole('button', { name: /saved to my trips/i })).toBeDisabled();
    expect(JSON.parse(localStorage.getItem('itinera.savedTrips.v1')!)).toHaveLength(1);
  });

  it('explains a link that is wrong or deleted, and offers a way out', async () => {
    const user = userEvent.setup();
    window.history.replaceState(null, '', `/?t=${UUID}`);
    vi.stubGlobal('fetch', stubFetch([[() => true, () => json({}, 404)]]).fn);

    render(<App />);
    expect(await screen.findByText('This link is wrong or the trip was deleted.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /plan a trip/i }));
    expect(await screen.findByText('day by day.')).toBeInTheDocument();
    expect(window.location.search).toBe('');
  });

  it('says so when the server is down', async () => {
    window.history.replaceState(null, '', `/?t=${UUID}`);
    vi.stubGlobal('fetch', stubFetch([[() => true, () => json({}, 500)]]).fn);
    render(<App />);
    expect(await screen.findByText('We could not load this trip right now.')).toBeInTheDocument();
  });
});

describe('App: landing and My trips', () => {
  it('starts on the landing with the search form', () => {
    vi.stubGlobal('fetch', stubFetch([]).fn);
    render(<App />);
    expect(screen.getByText(/your trip, planned/i)).toBeInTheDocument();
    expect(screen.getByRole('radiogroup', { name: 'What do you need?' })).toBeInTheDocument();
  });

  it('opens the saved trips panel and a trip from it', async () => {
    const user = userEvent.setup();
    const now = new Date().toISOString();
    localStorage.setItem(
      'itinera.savedTrips.v1',
      JSON.stringify([
        { id: 'a', createdAt: now, updatedAt: now, trip: { ...trip, scope: 'stays' }, option, plan: [{ places: null, itinerary: null }], remote: { id: UUID, editKey: 'k' } },
      ]),
    );
    vi.stubGlobal('fetch', stubFetch([]).fn);

    render(<App />);
    await user.click(screen.getByRole('button', { name: /my trips/i }));
    expect(await screen.findByRole('heading', { name: 'My trips.' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /open/i }));
    expect(await screen.findByRole('button', { name: 'Share link' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Your stay.' })).toBeInTheDocument();
  });
});
