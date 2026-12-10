import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { track } from '../lib/analytics';
import { ParseError, parseTrip, parsingAvailable } from '../lib/parse-client';
import type { ParsedTrip } from '../types';

const MAX_CHARS = 600;
const EXAMPLE = 'A week in Italy in May for two, around 4000 dollars, flying from Buenos Aires';

/**
 * Describe the trip in a sentence and the form below fills itself in. A model only reads the text:
 * the traveler reviews every field and the search itself is the same as ever. Hidden when the
 * server has no model configured.
 */
export function TripAssistant({ onParsed }: { onParsed: (trip: ParsedTrip) => void }) {
  const [available, setAvailable] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    parsingAvailable().then((ok) => !cancelled && setAvailable(ok));
    return () => {
      cancelled = true;
    };
  }, []);

  if (!available) return null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const request = text.trim();
    if (busy || request.length < 8) return;
    setBusy(true);
    setError(null);
    setNote(null);
    track('trip_described');
    try {
      const trip = await parseTrip(request);
      setNote(trip.note);
      onParsed(trip);
      track('trip_described_ok');
    } catch (err) {
      setError(err instanceof ParseError ? err.message : 'Something went wrong. Fill in the form instead.');
      track('trip_described_failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="hard-shadow mb-6 border border-ink bg-card" aria-label="Describe your trip">
      <div className="flex items-center justify-between border-b border-ink bg-mark px-5 py-2.5 text-black">
        <label htmlFor="trip-description" className="label text-black">
          Or just tell us
        </label>
        <span className="label text-black/70">We fill in the form</span>
      </div>
      <div className="flex flex-col gap-3 p-5">
        <textarea
          id="trip-description"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={MAX_CHARS}
          rows={3}
          placeholder={EXAMPLE}
          className="w-full resize-none border-0 border-b border-ink bg-transparent py-1 font-display text-xl font-semibold tracking-tight outline-none placeholder:font-normal placeholder:text-ink-3/50 focus:border-accent"
        />
        <div className="flex flex-wrap items-center gap-4">
          <button
            type="submit"
            disabled={busy || text.trim().length < 8}
            className="bg-ink px-5 py-2.5 font-mono text-xs font-medium uppercase tracking-widest text-paper transition hover:bg-accent hover:text-on-accent disabled:cursor-not-allowed disabled:opacity-35"
          >
            {busy ? 'Reading…' : 'Fill the form →'}
          </button>
          <span className="label normal-case tracking-normal">You review everything before searching.</span>
        </div>
        <div role="status" aria-live="polite" className="min-h-4">
          {error && <p className="font-mono text-sm text-accent">{error}</p>}
          {note && !error && <p className="border-l-2 border-accent bg-paper-2 px-3 py-2 text-sm text-ink-2">{note}</p>}
        </div>
      </div>
    </form>
  );
}
