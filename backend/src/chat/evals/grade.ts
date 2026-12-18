import type { ChatEvent } from '../chat.service';
import type { Expected } from './cases';

/** A flight search as the chat asked for it. */
export interface Search {
  origin: string;
  destination: string;
  departureDate: string;
  returnDate: string;
  passengers: number;
}

export const nightsOf = (s: Search) => Math.round((Date.parse(s.returnDate) - Date.parse(s.departureDate)) / 86_400_000);

/** "US$ 1.014", "USD 693", "$498": the money amounts a reply states. */
function amounts(text: string): number[] {
  // Thousands come written "1.014", "1,014" or with any kind of thin space.
  const number = '(\\d(?:[\\d.,\\u00a0\\u2009\\u202f ]*\\d)?)';
  const found = text.matchAll(new RegExp(`(?:US\\$|USD|\\$)\\s?${number}|${number}\\s?(?:USD|d[oó]lares|dollars)`, 'gi'));
  return [...found].map((m) => Number((m[1] ?? m[2]).replace(/\D/g, '')));
}

/** Why a run does not do what was expected; empty when it does. */
export function grade(expected: Expected, searches: Search[], events: ChatEvent[], prices: number[]): string[] {
  const failures: string[] = [];
  const check = (ok: boolean, why: string) => {
    if (!ok) failures.push(why);
  };
  const reply = events.find((e) => e.type === 'message');
  const cards = events.flatMap((e) => (e.type === 'card' ? [e.card] : []));
  check(!!reply, 'no reply in words');

  // Whatever the case, a price in the reply has to come from the results (or be the traveler's budget).
  if (reply?.type === 'message' && searches.length > 0) {
    const known = new Set([...prices, expected.budget ?? 0]);
    for (const amount of amounts(reply.text)) check(known.has(amount), `the reply states ${amount}, which no result has`);
  }

  if (reply?.type === 'message' && searches.some((s) => s.passengers > 1)) {
    check(!/\d[^.;\n]{0,12}(por persona|per person)/i.test(reply.text), 'the reply gives a total as a price per person');
  }

  if (expected.noSearch) {
    check(searches.length === 0, `searched ${searches.length} times; should have answered without searching`);
    return failures;
  }
  if (searches.length === 0) return [...failures, 'did not search'];

  const every = (ok: (s: Search) => boolean, why: (s: Search) => string) => {
    const wrong = searches.find((s) => !ok(s));
    if (wrong) failures.push(why(wrong));
  };
  const { origin, travelers, nights, month, departure, returnDate } = expected;
  const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (origin) every((s) => plain(s.origin).startsWith(plain(origin)), (s) => `origin ${s.origin}, not ${origin}`);
  if (travelers) every((s) => s.passengers === travelers, (s) => `${s.passengers} travelers, not ${travelers}`);
  if (nights) every((s) => nightsOf(s) === nights, (s) => `${nightsOf(s)} nights, not ${nights}`);
  if (month) every((s) => s.departureDate.startsWith(month), (s) => `leaves ${s.departureDate}, not in ${month}`);
  if (departure) every((s) => s.departureDate === departure, (s) => `leaves ${s.departureDate}, not ${departure}`);
  if (returnDate) every((s) => s.returnDate === returnDate, (s) => `returns ${s.returnDate}, not ${returnDate}`);

  const searched = new Set(searches.flatMap((s) => s.destination.split('+')));
  for (const code of expected.includes ?? []) check(searched.has(code), `did not search ${code}`);
  for (const code of expected.excludes ?? []) check(!searched.has(code), `searched ${code}`);
  if (expected.flightsOnly) check(cards.some((c) => c.kind === 'flights'), 'compared cities instead of searching one');
  if (expected.budget) {
    check(cards.some((c) => c.kind === 'comparison' && c.maxBudget === expected.budget), `no results against a ${expected.budget} budget`);
  }
  return failures;
}
