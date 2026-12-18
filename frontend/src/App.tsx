import { useEffect, useState } from 'react';
import { TripAssistant } from './components/TripAssistant';
import { TripItineraries } from './components/ItineraryPlanner';
import { Footer, Header, Ticker } from './components/Layout';
import { TripChat } from './components/TripChat';
import { TripLoading } from './components/TripLoading';
import { TripOptions } from './components/TripOptions';
import { TripChosen, TripError } from './components/TripResult';
import { TripForm } from './components/TripForm';
import { SavedTrips } from './components/SavedTrips';
import { ShareButton, SharedBanner } from './components/ShareBar';
import { track } from './lib/analytics';
import { useSavedTrips } from './lib/saved-trips';
import { useChat } from './lib/use-chat';
import { fetchSharedTrip, sharedIdFromLocation, shareUrl, type RemoteTripData } from './lib/server-trips';
import { fetchTripOptions, TripsError } from './lib/trips-client';
import type { ParsedTrip, TripOption, TripOptionsResponse, TripRequest } from './types';

type Phase =
  // `prefill`: a trip picked in the chat, loaded into the form for review.
  | { name: 'planning'; prefill?: ParsedTrip }
  | { name: 'chat' }
  | { name: 'loading'; trip: TripRequest }
  | { name: 'options'; trip: TripRequest; data: TripOptionsResponse }
  | { name: 'dashboard' }
  | { name: 'chosen'; id: string; trip: TripRequest; option: TripOption }
  | { name: 'error'; trip: TripRequest; error: string }
  // A trip opened from someone's share link: read-only, never written to this browser's saved trips unless asked.
  | { name: 'shared-loading' }
  | { name: 'shared-missing'; error: string }
  | { name: 'shared'; data: RemoteTripData; savedAs: string | null };

export default function App() {
  const [phase, setPhase] = useState<Phase>(() =>
    sharedIdFromLocation() ? { name: 'shared-loading' } : { name: 'planning' },
  );
  const saved = useSavedTrips();
  const chat = useChat();
  const leaveShared = () => {
    if (window.location.search) window.history.replaceState(null, '', window.location.pathname);
  };
  const reset = () => {
    leaveShared();
    setPhase({ name: 'planning' });
  };

  useEffect(() => {
    const id = sharedIdFromLocation();
    if (!id) return;
    let cancelled = false;
    fetchSharedTrip(id)
      .then((data) => {
        if (cancelled) return;
        if (!data) return setPhase({ name: 'shared-missing', error: 'This link is wrong or the trip was deleted.' });
        track('shared_trip_opened');
        setPhase({ name: 'shared', data, savedAs: null });
      })
      .catch(() => !cancelled && setPhase({ name: 'shared-missing', error: 'We could not load this trip right now.' }));
    return () => {
      cancelled = true;
    };
  }, []);
  const showTrips = () => {
    leaveShared();
    window.scrollTo({ top: 0 });
    setPhase({ name: 'dashboard' });
  };
  const showChat = () => {
    leaveShared();
    window.scrollTo({ top: 0 });
    setPhase({ name: 'chat' });
  };
  const openSaved = (id: string) => {
    const found = saved.trips.find((t) => t.id === id);
    if (!found) return;
    track('saved_trip_opened');
    window.scrollTo({ top: 0 });
    setPhase({ name: 'chosen', id, trip: found.trip, option: found.option });
  };

  const handleSubmit = async (trip: TripRequest) => {
    setPhase({ name: 'loading', trip });
    window.scrollTo({ top: 0 });
    track('trip_submitted', {
      scope: trip.scope,
      travelers: trip.travelers,
      has_budget: trip.maxBudget !== null,
    });
    try {
      const data = await fetchTripOptions(trip);
      track('trip_plan_succeeded', { status: data.status });
      // A destination left open is now a real city: the rest of the flow works with it.
      const resolved = data.anywhere
        ? { ...trip, destination: data.anywhere.city, stops: [{ city: data.anywhere.city, nights: trip.stops[0].nights }], anywhere: undefined }
        : trip;
      setPhase({ name: 'options', trip: resolved, data });
    } catch (err) {
      const error = err instanceof TripsError ? err.message : 'Could not reach the backend.';
      track('trip_plan_failed', { error });
      setPhase({ name: 'error', trip, error });
    }
  };

  return (
    <div className="flex min-h-svh flex-col">
      <Header onHome={reset} onTrips={showTrips} tripCount={saved.trips.length} onChat={chat.available ? showChat : undefined} />
      <Ticker />

      <main className="mx-auto w-full max-w-6xl flex-1 px-5 pb-8 pt-8 sm:px-8">
        {phase.name === 'planning' && <Landing onSubmit={handleSubmit} initial={phase.prefill} />}
        {phase.name === 'chat' && (
          <TripChat
            chat={chat}
            onPlan={(prefill) => {
              track('chat_result_planned');
              window.scrollTo({ top: 0 });
              setPhase({ name: 'planning', prefill });
            }}
          />
        )}
        {phase.name === 'loading' && <TripLoading trip={phase.trip} />}
        {phase.name === 'options' && (
          <TripOptions
            trip={phase.trip}
            data={phase.data}
            onChoose={(option, dates) => {
              track('trip_option_chosen', { level: option.level, scope: phase.trip.scope });
              window.scrollTo({ top: 0 });
              const trip = { ...phase.trip, ...dates };
              setPhase({ name: 'chosen', id: saved.create(trip, option), trip, option });
            }}
            onReset={reset}
          />
        )}
        {phase.name === 'dashboard' && (
          <SavedTrips
            trips={saved.trips}
            onOpen={openSaved}
            onDelete={(id) => {
              track('saved_trip_deleted');
              saved.remove(id);
            }}
            onNew={reset}
          />
        )}
        {phase.name === 'chosen' && (
          <TripChosen
            trip={phase.trip}
            option={phase.option}
            onReset={showTrips}
            resetLabel="← My trips"
            toolbar={(() => {
              const remote = saved.trips.find((t) => t.id === phase.id)?.remote;
              return remote ? <ShareButton url={shareUrl(remote.id)} /> : undefined;
            })()}
          >
            {/* The days are planned only for the full trip; flights-only and stays-only searches stop here. */}
            {phase.trip.scope === 'full' && (
              <TripItineraries
                key={phase.id}
                trip={phase.trip}
                option={phase.option}
                plan={saved.trips.find((t) => t.id === phase.id)?.plan}
                onSave={(index, state) => saved.updateStop(phase.id, index, state)}
              />
            )}
          </TripChosen>
        )}
        {phase.name === 'error' && <TripError error={phase.error} onReset={reset} />}
        {phase.name === 'shared-loading' && (
          <p className="label py-24 text-center" aria-busy="true">
            Opening the shared trip…
          </p>
        )}
        {phase.name === 'shared-missing' && (
          <TripError title="We couldn't open this trip." error={phase.error} onReset={reset} resetLabel="← Plan a trip" />
        )}
        {phase.name === 'shared' && (
          <TripChosen
            trip={phase.data.trip}
            option={phase.data.option}
            onReset={reset}
            resetLabel="← Plan your own"
            toolbar={
              <SharedBanner
                saved={phase.savedAs !== null}
                onPlanOwn={reset}
                onSave={() => {
                  track('shared_trip_saved');
                  const id = saved.add(phase.data.trip, phase.data.option, phase.data.plan);
                  setPhase({ ...phase, savedAs: id });
                }}
              />
            }
          >
            {phase.data.trip.scope === 'full' && (
              <TripItineraries
                trip={phase.data.trip}
                option={phase.data.option}
                plan={phase.data.plan}
                onSave={() => {}}
              />
            )}
          </TripChosen>
        )}
      </main>

      <Footer />
    </div>
  );
}

const PROOF = [
  { n: '01', title: 'A plan for every day', text: 'Places grouped by proximity, in an order that makes sense.' },
  { n: '02', title: 'Routes, stop by stop', text: 'Which bus, how long it takes, where to get off.' },
  { n: '03', title: 'Flights and a stay that fit', text: 'Real prices, checked against your budget.' },
] as const;

function Landing({ onSubmit, initial }: { onSubmit: (trip: TripRequest) => void; initial?: ParsedTrip }) {
  const [prefill, setPrefill] = useState<{ id: number; trip: ParsedTrip } | undefined>(
    initial && { id: 1, trip: initial },
  );
  return (
    // Two halves from lg up: the pitch on the left, the form beside it; stacked on small screens.
    <div className="grid items-start gap-12 pb-10 pt-4 lg:grid-cols-2 lg:gap-16 lg:pt-8">
      <section className="animate-rise flex flex-col gap-10">
        <h1 className="display text-[clamp(3.25rem,13vw,5rem)] lg:text-[clamp(3.25rem,6.4vw,5.75rem)]">
          {/* relative: paints above the next line's highlight, which would otherwise clip the comma's tail */}
          <span className="relative">Your trip, planned</span>{' '}
          <span className="bg-mark px-2 text-black [box-decoration-break:clone]">day by day.</span>
        </h1>
        <p className="max-w-lg text-xl leading-snug text-ink-2">
          Tell us where, when and your budget. Itinera finds flights and a hotel that fit, then lays out every day:
          what to see, in what order, and exactly how to get between stops.
        </p>
        <dl>
          {PROOF.map(({ n, title, text }) => (
            <div key={n} className="grid grid-cols-[3.5rem_1fr] gap-4 border-t border-ink py-4 last:border-b">
              <dt className="font-mono text-sm text-accent">{n}</dt>
              <dd>
                <b className="font-display text-xl font-semibold tracking-tight">{title}.</b>{' '}
                <span className="text-ink-2">{text}</span>
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <div className="animate-rise" style={{ animationDelay: '120ms' }}>
        <TripAssistant onParsed={(trip) => setPrefill((prev) => ({ id: (prev?.id ?? 0) + 1, trip }))} />
        <TripForm onSubmit={onSubmit} prefill={prefill} />
      </div>
    </div>
  );
}
