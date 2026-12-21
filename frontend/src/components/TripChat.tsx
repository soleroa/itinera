import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { formatDateRange, formatUsd, nightsBetween, plural } from '../lib/format';
import type { Chat } from '../lib/use-chat';
import type { ChatCard, ParsedTrip, Stay } from '../types';

const EXAMPLES = [
  'The cheapest city in Europe in March, from Buenos Aires, 10 nights, just me',
  'A beach in February for two, up to 2000 dollars',
  'Flights from Buenos Aires to Madrid, March 10 to 20, for two',
];

const stopsLabel = (stops: number) => (stops === 0 ? 'Nonstop' : plural(stops, 'stop'));

interface Pick {
  place: string;
  departure: string;
  returnDate: string;
}

/** Talk to the assistant: it asks what is missing, searches, and shows real prices. */
export function TripChat({ chat, onPlan }: { chat: Chat; onPlan: (trip: ParsedTrip) => void }) {
  const [text, setText] = useState('');
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'nearest' });
  }, [chat.entries.length, chat.status]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (chat.busy || !text.trim()) return;
    void chat.send(text);
    setText('');
  };

  return (
    <section className="mx-auto flex max-w-3xl flex-col gap-5" aria-label="Chat">
      <h1 className="display text-5xl sm:text-6xl">Ask Itinera.</h1>
      {chat.entries.length === 0 && (
        <div className="flex flex-col items-start gap-2">
          <p className="text-ink-2">Say what you want to find. For example:</p>
          {EXAMPLES.map((example) => (
            <button
              key={example}
              type="button"
              onClick={() => setText(example)}
              className="border border-line bg-card px-3 py-2 text-left text-sm hover:border-ink"
            >
              {example}
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-col gap-4" role="log">
        {chat.entries.map((entry, i) => {
          if (entry.kind === 'card') {
            return entry.card.kind === 'stays' ? (
              <Stays key={i} card={entry.card} />
            ) : (
              <Results key={i} card={entry.card} onPlan={onPlan} />
            );
          }
          if (entry.kind === 'user') {
            return (
              <p key={i} className="max-w-[85%] self-end whitespace-pre-wrap bg-ink px-4 py-2.5 text-paper">
                {entry.text}
              </p>
            );
          }
          return (
            <p
              key={i}
              className={`max-w-[85%] self-start whitespace-pre-wrap border px-4 py-2.5 ${
                entry.kind === 'error' ? 'border-accent font-mono text-sm text-accent' : 'border-line bg-card'
              }`}
            >
              {entry.text}
            </p>
          );
        })}
      </div>
      <p role="status" aria-live="polite" className="label min-h-4 normal-case tracking-normal">
        {chat.status}
      </p>
      <div ref={end} />

      <form onSubmit={submit} className="hard-shadow flex items-center gap-3 border border-ink bg-card p-3">
        <input
          aria-label="Your message"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={1000}
          placeholder="Where do you want to go?"
          className="min-w-0 flex-1 bg-transparent px-2 py-1 text-lg outline-none placeholder:text-ink-3/60"
        />
        {chat.busy ? (
          <button type="button" onClick={chat.stop} className="border border-ink px-4 py-2 font-mono text-xs uppercase tracking-widest">
            Stop
          </button>
        ) : (
          <button
            type="submit"
            disabled={!text.trim()}
            className="bg-ink px-5 py-2.5 font-mono text-xs font-medium uppercase tracking-widest text-paper hover:bg-accent hover:text-on-accent disabled:opacity-35"
          >
            Send →
          </button>
        )}
      </form>
    </section>
  );
}

/** A search result: prices straight from the search, with a way to carry one into the planner. */
function Results({ card, onPlan }: { card: Exclude<ChatCard, { kind: 'stays' }>; onPlan: (trip: ParsedTrip) => void }) {
  const plan = ({ place, departure, returnDate }: Pick) =>
    onPlan({
      scope: 'full',
      origin: card.origin,
      stops: [{ city: place, nights: nightsBetween(departure, returnDate) }],
      departure,
      returnDate,
      travelers: card.travelers,
      maxBudgetUsd: card.kind === 'comparison' ? (card.maxBudget ?? null) : null,
      note: null,
    });
  const travelers = plural(card.travelers, 'traveler');
  const title =
    card.kind === 'comparison'
      ? `From ${card.origin} · ${plural(card.nights, 'night')} · ${travelers}${card.maxBudget ? ` · budget ${formatUsd(card.maxBudget)}` : ''}`
      : `${card.origin} → ${card.destination} · ${formatDateRange(card.departure, card.returnDate)} · ${travelers}`;
  const rows =
    card.kind === 'comparison'
      ? card.rows.map((r) => ({ ...r, name: r.city, detail: `${formatDateRange(r.departure, r.returnDate)} · ${r.airline}` }))
      : card.flights.map((f) => ({
          place: card.place,
          departure: card.departure,
          returnDate: card.returnDate,
          name: f.airline,
          detail: '',
          price: f.totalPrice,
          stops: f.stops,
          link: f.link,
          stay: undefined,
          total: undefined,
        }));
  const budget = card.kind === 'comparison' ? card.maxBudget : undefined;
  const withStays = rows.some((r) => r.stay);

  return (
    <div className="border border-ink bg-card">
      <p className="label border-b border-ink bg-paper-2 px-4 py-2 text-ink">{title}</p>
      <ul>
        {rows.map((row, i) => (
          <li key={i} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line px-4 py-3 last:border-b-0">
            <div className="min-w-40 flex-1">
              <b className="font-display text-lg">{row.name}</b>
              <p className="font-mono text-xs text-ink-2">
                {[row.detail, stopsLabel(row.stops)].filter(Boolean).join(' · ')}
              </p>
              {row.stay && (
                <p className="font-mono text-xs text-ink-2">
                  Flights {formatUsd(row.price)} +{' '}
                  <a href={row.stay.link} target="_blank" rel="noreferrer" className="underline">
                    {row.stay.name}
                  </a>{' '}
                  {formatUsd(row.stay.price)}
                  {row.stay.rating ? ` · ★ ${row.stay.rating}` : ''}
                </p>
              )}
            </div>
            <span className="text-right font-mono">
              <span className="block text-lg font-semibold">{formatUsd(row.total ?? row.price)}</span>
              {budget !== undefined && row.total !== undefined && (
                <span className={`block text-xs ${row.total <= budget ? 'text-ok' : 'text-accent'}`}>
                  {row.total <= budget ? 'Within budget' : `${formatUsd(row.total - budget)} over`}
                </span>
              )}
            </span>
            <a href={row.link} target="_blank" rel="noreferrer" className="text-sm underline">
              Flights
            </a>
            <button type="button" onClick={() => plan(row)} className="border border-ink px-3 py-1.5 font-mono text-xs uppercase tracking-widest hover:bg-ink hover:text-paper">
              Plan this trip
            </button>
          </li>
        ))}
      </ul>
      <p className="border-t border-line px-4 py-2 text-xs text-ink-3">
        {withStays
          ? 'Round-trip flights plus one hotel, in USD for everyone. The hotel is the cheapest rated 4+ found.'
          : 'Round-trip flights in USD for everyone, no hotel.'}
        {card.kind === 'comparison' && ' Only the cities and dates searched were compared.'}
        {card.kind === 'comparison' && card.failed.length > 0 && ` Could not search: ${card.failed.join(', ')}.`}
      </p>
    </div>
  );
}

/** Places to stay the traveler asked for: prices straight from the search, each with its listing. */
function Stays({ card }: { card: Extract<ChatCard, { kind: 'stays' }> }) {
  const nights = nightsBetween(card.checkIn, card.checkOut);
  return (
    <div className="border border-ink bg-card">
      <p className="label border-b border-ink bg-paper-2 px-4 py-2 text-ink">
        {card.query ? `${card.query} · ` : ''}
        {card.place} · {formatDateRange(card.checkIn, card.checkOut)} · {plural(nights, 'night')} · {plural(card.travelers, 'traveler')}
      </p>
      {card.query && !card.matched && (
        <p className="border-b border-line px-4 py-2 text-sm text-accent">
          No property is named “{card.query}” in these results. They are what the search returned for it, and the area is not checked.
        </p>
      )}
      <ul>
        {card.stays.map((stay: Stay, i) => (
          <li key={i} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line px-4 py-3 last:border-b-0">
            <div className="min-w-40 flex-1">
              <b className="font-display text-lg">{stay.name}</b>
              <p className="font-mono text-xs text-ink-2">
                {[stay.category, stay.rating ? `★ ${stay.rating}` : undefined, `${formatUsd(stay.pricePerNight)} a night`]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
            <span className="text-right font-mono text-lg font-semibold">{formatUsd(stay.totalPrice)}</span>
            <a href={stay.link} target="_blank" rel="noreferrer" className="text-sm underline">
              View
            </a>
          </li>
        ))}
      </ul>
      <p className="border-t border-line px-4 py-2 text-xs text-ink-3">
        Total for the whole stay, in USD. Itinera does not book: the link opens the listing.
      </p>
    </div>
  );
}
