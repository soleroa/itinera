import { useCallback, useEffect, useRef, useState } from 'react';
import type { Itinerary, TripOption, TripRequest } from '../types';
import {
  createRemoteTrip,
  deleteRemoteTrip,
  ServerSavingUnavailable,
  updateRemotePlan,
  type RemoteRef,
} from './server-trips';

/** A trip the traveler picked, plus the work done on it (places, built itinerary). */
export interface SavedTrip {
  id: string;
  createdAt: string;
  updatedAt: string;
  trip: TripRequest;
  option: TripOption;
  /** One plan per stop of the trip, in order. */
  plan: StopPlan[];
  /** Set once the trip is also stored on the server (what makes it shareable). */
  remote?: RemoteRef;
}

/** The work done on one city: its places and, once built, its itinerary. */
export interface StopPlan {
  /** Places to visit; null until the suggestions were loaded the first time. */
  places: string[] | null;
  itinerary: Itinerary | null;
}

const emptyPlan = (): StopPlan => ({ places: null, itinerary: null });

const KEY = 'itinera.savedTrips.v1';

/**
 * Trips saved before multi-city support had one stay and one plan; bring them to the current shape
 * so they keep opening.
 */
function migrate(raw: Record<string, any>): SavedTrip {
  const trip = { scope: 'full', ...raw.trip };
  if (!Array.isArray(trip.stops) || trip.stops.length === 0) {
    const nights = Math.max(
      1,
      Math.round((Date.parse(trip.returnDate) - Date.parse(trip.departure)) / 86_400_000),
    );
    trip.stops = [{ city: trip.destination, nights }];
  }
  const option = { ...raw.option };
  if (!Array.isArray(option.accommodations)) {
    option.accommodations = option.accommodation ? [option.accommodation] : [];
    delete option.accommodation;
  }
  const plan: StopPlan[] = Array.isArray(raw.plan)
    ? raw.plan
    : [{ places: raw.places ?? null, itinerary: raw.itinerary ?? null }];
  while (plan.length < trip.stops.length) plan.push(emptyPlan());
  const { places: _places, itinerary: _itinerary, ...rest } = raw;
  return { ...rest, trip, option, plan } as SavedTrip;
}

function read(): SavedTrip[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((t) => t?.trip && t?.option)
      .map(migrate)
      .filter((t) => t.option.accommodations.length > 0);
  } catch {
    return [];
  }
}

function write(trips: SavedTrip[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(trips));
  } catch {
    // Storage full or blocked: the panel keeps working in memory for this session.
  }
}

function newId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** Wait this long after the last edit before sending the plan to the server. */
const PUSH_DELAY_MS = 800;

/**
 * Saved trips, newest activity first. The browser's localStorage is the source of truth, so the
 * panel works with no server; when the server has a database, each trip is also mirrored there,
 * which is what gives it a share link. Mirroring failures never get in the way.
 */
export function useSavedTrips() {
  const [trips, setTrips] = useState<SavedTrip[]>(read);
  const tripsRef = useRef(trips);
  tripsRef.current = trips;
  /** Set when the server says it cannot store trips; no more attempts until the page is reloaded. */
  const serverOff = useRef(false);
  const uploading = useRef(new Set<string>());
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  // Keep several tabs in sync.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => e.key === KEY && setTrips(read());
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const commit = useCallback((update: (prev: SavedTrip[]) => SavedTrip[]) => {
    setTrips((prev) => {
      const next = update(prev).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      write(next);
      return next;
    });
  }, []);

  const giveUpOn = (error: unknown) => {
    if (error instanceof ServerSavingUnavailable) serverOff.current = true;
  };

  /** Sends the latest plan of a mirrored trip, after a short pause so typing does not flood the server. */
  const schedulePush = useCallback((id: string) => {
    clearTimeout(timers.current.get(id));
    timers.current.set(
      id,
      setTimeout(async () => {
        timers.current.delete(id);
        const saved = tripsRef.current.find((t) => t.id === id);
        if (!saved?.remote || serverOff.current) return;
        try {
          await updateRemotePlan(saved.remote, saved.plan);
        } catch (error) {
          giveUpOn(error);
        }
      }, PUSH_DELAY_MS),
    );
  }, []);

  /** Mirrors a trip on the server and remembers where it went. */
  const upload = useCallback(
    async (saved: SavedTrip) => {
      if (saved.remote || serverOff.current || uploading.current.has(saved.id)) return;
      uploading.current.add(saved.id);
      try {
        const remote = await createRemoteTrip({ trip: saved.trip, option: saved.option, plan: saved.plan });
        // updatedAt is left alone: mirroring is not an edit, so the panel order does not change.
        commit((prev) => prev.map((t) => (t.id === saved.id ? { ...t, remote } : t)));
        schedulePush(saved.id); // anything edited while the upload was in flight
      } catch (error) {
        giveUpOn(error);
      } finally {
        uploading.current.delete(saved.id);
      }
    },
    [commit, schedulePush],
  );

  // Trips saved before the server existed (or while it was down) get mirrored once it is reachable.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      for (const saved of tripsRef.current.filter((t) => !t.remote)) {
        if (cancelled || serverOff.current) return;
        await upload(saved);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [upload]);

  const add = useCallback(
    (trip: TripRequest, option: TripOption, plan?: StopPlan[]): string => {
      const now = new Date().toISOString();
      const saved: SavedTrip = {
        id: newId(),
        createdAt: now,
        updatedAt: now,
        trip,
        option,
        plan: plan ?? trip.stops.map(emptyPlan),
      };
      commit((prev) => [...prev, saved]);
      void upload(saved);
      return saved.id;
    },
    [commit, upload],
  );

  const create = useCallback((trip: TripRequest, option: TripOption): string => add(trip, option), [add]);

  /** Stores the work done on one city of a saved trip. */
  const updateStop = useCallback(
    (id: string, index: number, state: StopPlan) => {
      commit((prev) =>
        prev.map((t) =>
          t.id === id
            ? {
                ...t,
                plan: t.plan.map((p, i) => (i === index ? state : p)),
                updatedAt: new Date().toISOString(),
              }
            : t,
        ),
      );
      schedulePush(id);
    },
    [commit, schedulePush],
  );

  const remove = useCallback(
    (id: string) => {
      const saved = tripsRef.current.find((t) => t.id === id);
      clearTimeout(timers.current.get(id));
      timers.current.delete(id);
      commit((prev) => prev.filter((t) => t.id !== id));
      if (saved?.remote && !serverOff.current) {
        deleteRemoteTrip(saved.remote).catch(giveUpOn);
      }
    },
    [commit],
  );

  return { trips, create, add, updateStop, remove };
}
