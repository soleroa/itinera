import { describe, expect, it, vi } from 'vitest';
import {
  createRemoteTrip,
  deleteRemoteTrip,
  fetchSharedTrip,
  ServerSavingUnavailable,
  sharedIdFromLocation,
  shareUrl,
  updateRemotePlan,
} from './server-trips';
import { json, option, stubFetch, trip, UUID } from '../test/fixtures';

const data = { trip, option, plan: [{ places: null, itinerary: null }] };

describe('server trips client', () => {
  it('creates a trip and returns where it lives', async () => {
    const { fn, calls } = stubFetch([[(_u, i) => i?.method === 'POST', () => json({ id: UUID, editKey: 'secret' })]]);
    vi.stubGlobal('fetch', fn);
    await expect(createRemoteTrip(data)).resolves.toEqual({ id: UUID, editKey: 'secret' });
    expect(calls[0].url).toBe('/trips/saved');
    expect(JSON.parse(String(calls[0].init?.body))).toEqual(data);
  });

  it('stops trying when the server has no database or rate limits us', async () => {
    for (const status of [503, 429]) {
      vi.stubGlobal('fetch', stubFetch([[() => true, () => json({}, status)]]).fn);
      await expect(createRemoteTrip(data)).rejects.toBeInstanceOf(ServerSavingUnavailable);
    }
  });

  it('reads a shared trip, and gives null for a wrong or deleted link', async () => {
    vi.stubGlobal('fetch', stubFetch([[(u) => u.endsWith(UUID), () => json(data)]]).fn);
    await expect(fetchSharedTrip(UUID)).resolves.toEqual(data);
    vi.stubGlobal('fetch', stubFetch([[() => true, () => json({}, 404)]]).fn);
    await expect(fetchSharedTrip(UUID)).resolves.toBeNull();
    vi.stubGlobal('fetch', stubFetch([[() => true, () => json({}, 400)]]).fn);
    await expect(fetchSharedTrip('nope')).resolves.toBeNull();
  });

  it('surfaces other server failures when reading', async () => {
    vi.stubGlobal('fetch', stubFetch([[() => true, () => json({}, 500)]]).fn);
    await expect(fetchSharedTrip(UUID)).rejects.toThrow('500');
  });

  it('sends the edit key to update and delete', async () => {
    const { fn, calls } = stubFetch([[() => true, () => new Response(null, { status: 204 })]]);
    vi.stubGlobal('fetch', fn);
    const ref = { id: UUID, editKey: 'secret' };
    await updateRemotePlan(ref, data.plan);
    await deleteRemoteTrip(ref);
    expect(calls[0].init?.method).toBe('PUT');
    expect(calls[1].init?.method).toBe('DELETE');
    for (const c of calls) {
      expect((c.init!.headers as Record<string, string>)['X-Edit-Key']).toBe('secret');
      expect(c.url).toBe(`/trips/saved/${UUID}`);
    }
  });

  it('tolerates a trip already gone when updating', async () => {
    vi.stubGlobal('fetch', stubFetch([[() => true, () => json({}, 404)]]).fn);
    await expect(updateRemotePlan({ id: UUID, editKey: 'k' }, [])).resolves.toBeUndefined();
  });

  it('builds the share link and reads the id back from the address bar', () => {
    expect(shareUrl(UUID)).toBe(`${window.location.origin}/?t=${UUID}`);
    expect(sharedIdFromLocation()).toBeNull();
    window.history.replaceState(null, '', `/?t=${UUID}`);
    expect(sharedIdFromLocation()).toBe(UUID);
    window.history.replaceState(null, '', '/?t=not-a-uuid');
    expect(sharedIdFromLocation()).toBeNull();
  });
});
