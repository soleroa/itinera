import { useState } from 'react';
import type { Accommodation, Choice, Flight, TripOption } from '../types';
import { formatDate, formatUsd, returnTimes } from '../lib/format';
import { Eyebrow } from './Layout';
import { BudgetMeter, FlightRow, StayRow } from './TripParts';

/** Drops the `recommended` flag so a chosen item is stored like any other. */
function plain<T>(item: Choice<T>): T {
  const { recommended: _recommended, ...rest } = item;
  return rest as unknown as T;
}

/** Lets the traveler mix any listed flight with any listed stay. The recommended ones start selected. */
export function TripCustomPicker({
  flights,
  stays,
  cities,
  reason,
  maxBudget,
  onChoose,
}: {
  flights: Choice<Flight>[];
  /** One list of stays per city of the trip. */
  stays: Choice<Accommodation>[][];
  /** City of each list in `stays`. */
  cities: string[];
  reason: string;
  maxBudget: number | null;
  onChoose: (option: TripOption) => void;
}) {
  const [flightIdx, setFlightIdx] = useState(Math.max(0, flights.findIndex((f) => f.recommended)));
  const [stayIdx, setStayIdx] = useState<number[]>(() =>
    stays.map((list) => Math.max(0, list.findIndex((s) => s.recommended))),
  );
  // When the way back is searched apart from the way out, each flight offers several returns; the
  // cheapest (the first) starts selected. The pick is remembered per flight.
  const [returnIdx, setReturnIdx] = useState<Record<number, number>>({});
  // Flights are absent for a stays-only search, and stays for a flights-only one.
  const picked = flights[flightIdx] ?? null;
  const returns = picked?.returns ?? [];
  const chosenReturn = returns[returnIdx[flightIdx] ?? 0] ?? picked?.returnFlight;
  /** A flight with the return the traveler picked (and its price) in place of the cheapest one. */
  const withReturn = (f: Choice<Flight>, i: number): Choice<Flight> => {
    const back = f.returns?.[returnIdx[i] ?? 0];
    return back && f.outboundPrice != null
      ? { ...f, totalPrice: f.outboundPrice + back.price, returnFlight: back }
      : f;
  };
  const flight = picked ? withReturn(picked, flightIdx) : null;
  const chosenStays = stays.map((list, i) => list[stayIdx[i]]);
  const total = (flight?.totalPrice ?? 0) + chosenStays.reduce((sum, s) => sum + s.totalPrice, 0);
  const multi = stays.length > 1;
  const both = flights.length > 0 && stays.length > 0;

  return (
    <section className="flex flex-col gap-8">
      <div className="flex flex-col gap-3">
        <Eyebrow>{both ? 'Mix and match' : 'All options'}</Eyebrow>
        <h2 className="display text-5xl sm:text-6xl">
          {both ? 'Pick your own flight and stay.' : flights.length > 0 ? 'More flights to choose from.' : 'More stays to choose from.'}
        </h2>
        <p className="max-w-2xl text-ink-2">
          Our recommendation is preselected: <b>{reason.toLowerCase()}</b>. Change anything and the total updates.
        </p>
      </div>

      <div className={`grid gap-8 ${both ? 'lg:grid-cols-2' : ''}`}>
        {flights.length > 0 && (
        <div className="flex flex-col gap-8">
        <ChoiceList title={multi ? 'Flights (in and out)' : 'Flights'} count={flights.length}>
          {flights.map((f, i) => {
            const shown = withReturn(f, i);
            return (
              <ChoiceItem
                key={`${f.airline}-${f.outboundDeparture}-${f.totalPrice}-${i}`}
                selected={i === flightIdx}
                recommended={f.recommended}
                price={shown.totalPrice}
                onSelect={() => setFlightIdx(i)}
                label={`${f.airline}, ${formatDate(f.outboundDeparture.slice(0, 10))}`}
              >
                <FlightRow flight={shown} priceLabel={multi ? 'in and out' : 'round trip'} />
              </ChoiceItem>
            );
          })}
        </ChoiceList>
        {returns.length > 1 && (
          <div className="flex flex-col gap-3">
            <ChoiceList title="Return flight" count={returns.length}>
              {returns.map((back, i) => (
                <ChoiceItem
                  key={`${back.airline}-${back.departure}-${i}`}
                  selected={back === chosenReturn}
                  recommended={false}
                  price={back.price}
                  onSelect={() => setReturnIdx((prev) => ({ ...prev, [flightIdx]: i }))}
                  label={`Return ${back.airline}, ${returnTimes(back)}`}
                >
                  <p className="font-medium">
                    {back.airline} <span className="font-normal text-ink-3">· {back.stops === 0 ? 'Direct' : `${back.stops} stop${back.stops === 1 ? '' : 's'}`}</span>
                  </p>
                  <p className="font-mono text-sm text-ink-2">{returnTimes(back)}</p>
                </ChoiceItem>
              ))}
            </ChoiceList>
            <p className="label normal-case tracking-normal">The price shown is the return leg alone; your total updates.</p>
          </div>
        )}
        </div>
        )}
        <div className="flex flex-col gap-8">
          {stays.map((list, c) => (
            <ChoiceList key={cities[c] ?? c} title={multi ? `Stays in ${cities[c]}` : 'Stays'} count={list.length}>
              {list.map((s, i) => (
                <ChoiceItem
                  key={`${s.name}-${s.totalPrice}-${i}`}
                  selected={i === stayIdx[c]}
                  recommended={s.recommended}
                  price={s.totalPrice}
                  onSelect={() => setStayIdx((prev) => prev.map((v, k) => (k === c ? i : v)))}
                  label={s.name}
                >
                  <StayRow stay={s} />
                </ChoiceItem>
              ))}
            </ChoiceList>
          ))}
        </div>
      </div>

      <div className="hard-shadow sticky bottom-4 z-10 grid gap-4 border border-ink bg-card p-5 sm:grid-cols-[auto_1fr_auto] sm:items-center sm:gap-8">
        <div>
          <p className="label">Your total</p>
          <p className="display text-5xl tabular-nums">{formatUsd(total)}</p>
        </div>
        <BudgetMeter total={total} max={maxBudget} />
        <button
          onClick={() => {
            // The other returns on offer are not part of the trip once one is chosen.
            const { returns: _others, ...chosen } = flight ? plain(flight) : ({} as Flight);
            onChoose({ level: 'custom', flight: flight ? chosen : null, accommodations: chosenStays.map(plain), total });
          }}
          className="bg-ink px-6 py-4 font-display text-xl font-semibold tracking-tight text-paper transition hover:bg-accent hover:text-on-accent"
        >
          Choose this trip →
        </button>
      </div>
    </section>
  );
}

function ChoiceList({ title, count, children }: { title: string; count: number; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-3">
      <p className="label text-ink">
        {title} · {count}, cheapest first
      </p>
      <ul className="flex flex-col gap-3" role="radiogroup" aria-label={title}>
        {children}
      </ul>
    </div>
  );
}

function ChoiceItem({
  selected,
  recommended,
  price,
  label,
  onSelect,
  children,
}: {
  selected: boolean;
  recommended: boolean;
  price: number;
  label: string;
  onSelect: () => void;
  children: React.ReactNode;
}) {
  return (
    <li
      className={`border bg-card transition ${selected ? 'border-2 border-accent' : 'border-ink'}`}
    >
      <button
        role="radio"
        aria-checked={selected}
        aria-label={`${label}, ${formatUsd(price)}`}
        onClick={onSelect}
        className="flex w-full items-center justify-between gap-3 border-b border-line px-4 py-2 text-left"
      >
        <span className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className={`h-3.5 w-3.5 rounded-full border border-ink ${selected ? 'bg-accent' : 'bg-paper'}`}
          />
          {recommended && (
            <span className="bg-mark px-2 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-widest text-black">
              Recommended
            </span>
          )}
        </span>
        <span className="font-display text-2xl font-semibold tabular-nums">{formatUsd(price)}</span>
      </button>
      <div className="px-4 pb-3">{children}</div>
    </li>
  );
}
