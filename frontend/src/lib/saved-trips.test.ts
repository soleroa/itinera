import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useSavedTrips } from './saved-trips';
import { json, option, stubFetch, trip, UUID } from '../test/fixtures';

const KEY = 'itinera.savedTrips.v1';
const stored = () => JSON.parse(localStorage.getItem(KEY) ?? '[]');

/** A server that stores trips; `status` makes every call fail the same way. */
function server(status?: number) {
  return stubFetch([
    [(_u, i) => i?.method === 'POST', () => (status ? json({}, status) : json({ id: UUID, editKey: 'secret' }))],
    [(_u, i) => i?.method === 'PUT', () => new Response(null, { status: status ?? 204 })],
    [(_u, i) => i?.method === 'DELETE', () => new Response(null, { status: status ?? 204 })],
  ]);
}

describe('useSavedTrips', () => {
  it('saves a trip in the browser and mirrors it on the server', async () => {
    const { fn, calls } = server();
    vi.stubGlobal('fetch', fn);
    const { result } = renderHook(() => useSavedTrips());

    act(() => {
      result.current.create(trip, option);
    });
    expect(result.current.trips).toHaveLength(1);
    expect(stored()).toHaveLength(1);
    expect(result.current.trips[0].plan).toEqual([{ places: null, itinerary: null }]);

    await waitFor(() => expect(result.current.trips[0].remote).toEqual({ id: UUID, editKey: 'secret' }));
    expect(calls.filter((c) => c.init?.method === 'POST')).toHaveLength(1);
    expect(stored()[0].remote.id).toBe(UUID);
  });

  it('works with no server: the trip stays local and no further attempts are made', async () => {
    const { fn, calls } = server(503);
    vi.stubGlobal('fetch', fn);
    const { result } = renderHook(() => useSavedTrips());

    act(() => {
      result.current.create(trip, option);
    });
    await waitFor(() => expect(calls).toHaveLength(1));
    act(() => {
      result.current.create({ ...trip, destination: 'Mendoza' }, option);
    });
    expect(result.current.trips).toHaveLength(2);
    expect(result.current.trips.every((t) => !t.remote)).toBe(true);
    await new Promise((r) => setTimeout(r, 20));
    expect(calls).toHaveLength(1); // gave up for this session
  });

  it('debounces plan edits into one update, and puts the edited trip first', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { fn, calls } = server();
    vi.stubGlobal('fetch', fn);
    const { result } = renderHook(() => useSavedTrips());

    let id = '';
    act(() => {
      id = result.current.create(trip, option);
    });
    await waitFor(() => expect(result.current.trips[0].remote).toBeDefined());

    act(() => {
      result.current.updateStop(id, 0, { places: ['Cerro Catedral'], itinerary: null });
      result.current.updateStop(id, 0, { places: ['Cerro Catedral', 'Isla Victoria'], itinerary: null });
    });
    expect(calls.filter((c) => c.init?.method === 'PUT')).toHaveLength(0);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(900);
    });
    const puts = calls.filter((c) => c.init?.method === 'PUT');
    expect(puts).toHaveLength(1);
    expect(JSON.parse(String(puts[0].init?.body)).plan[0].places).toEqual(['Cerro Catedral', 'Isla Victoria']);
    expect(stored()[0].plan[0].places).toHaveLength(2);
  });

  it('deletes locally and tells the server', async () => {
    const { fn, calls } = server();
    vi.stubGlobal('fetch', fn);
    const { result } = renderHook(() => useSavedTrips());
    let id = '';
    act(() => {
      id = result.current.create(trip, option);
    });
    await waitFor(() => expect(result.current.trips[0].remote).toBeDefined());

    act(() => result.current.remove(id));
    expect(result.current.trips).toHaveLength(0);
    expect(stored()).toHaveLength(0);
    await waitFor(() => expect(calls.some((c) => c.init?.method === 'DELETE')).toBe(true));
  });

  it('uploads trips saved earlier that never reached the server', async () => {
    const { fn, calls } = server();
    vi.stubGlobal('fetch', fn);
    const now = new Date().toISOString();
    localStorage.setItem(KEY, JSON.stringify([{ id: 'old', createdAt: now, updatedAt: now, trip, option, plan: [{ places: null, itinerary: null }] }]));
    const { result } = renderHook(() => useSavedTrips());
    await waitFor(() => expect(result.current.trips[0].remote?.id).toBe(UUID));
    expect(calls.filter((c) => c.init?.method === 'POST')).toHaveLength(1);
  });

  it('migrates a trip saved before multi-city support', () => {
    vi.stubGlobal('fetch', server(503).fn);
    const now = new Date().toISOString();
    const { stops: _stops, ...legacyTrip } = trip;
    const { accommodations, ...legacyOption } = option;
    localStorage.setItem(
      KEY,
      JSON.stringify([
        {
          id: 'legacy',
          createdAt: now,
          updatedAt: now,
          trip: legacyTrip,
          option: { ...legacyOption, accommodation: accommodations[0] },
          places: ['Cerro Catedral'],
          itinerary: null,
        },
      ]),
    );
    const { result } = renderHook(() => useSavedTrips());
    const [saved] = result.current.trips;
    expect(saved.trip.stops).toEqual([{ city: 'Bariloche', nights: 3 }]);
    expect(saved.option.accommodations).toHaveLength(1);
    expect(saved.plan).toEqual([{ places: ['Cerro Catedral'], itinerary: null }]);
  });

  it('ignores corrupt storage and entries it cannot read', () => {
    vi.stubGlobal('fetch', server(503).fn);
    localStorage.setItem(KEY, '{not json');
    expect(renderHook(() => useSavedTrips()).result.current.trips).toEqual([]);
    localStorage.setItem(KEY, JSON.stringify([{ nothing: true }, 'x', null]));
    expect(renderHook(() => useSavedTrips()).result.current.trips).toEqual([]);
  });
});
