import 'dotenv/config';
import { nightsOf, grade, Search } from './grade';
import { CASES, EvalCase, TODAY } from './cases';
import { ChatEvent, ChatService } from '../chat.service';
import { ChatTools } from '../chat.tools';
import { GroqClient } from '../groq.client';

/**
 * Runs the cases against the real model, with made-up flights and hotels: it checks what the chat
 * decides to search, and spends no SerpApi quota. `npm run eval:chat [-- name ...]`.
 */
const PRICE = 500;
const HOTEL = 200;
/** Groq's free plan allows few tokens a minute: wait and try the case again. */
const RATE_LIMIT_WAIT_MS = 65_000;
const RATE_LIMIT_TRIES = 4;

async function runCase(chat: (searches: Search[]) => ChatService, one: EvalCase) {
  const searches: Search[] = [];
  const events: ChatEvent[] = [];
  await chat(searches).reply(one.turns, (e) => events.push(e), undefined, TODAY);
  return { searches, events };
}

async function main() {
  const key = process.env.GROQ_API_KEY;
  if (!key) throw new Error('GROQ_API_KEY is not set (backend/.env).');
  const model = new GroqClient(key);
  const chat = (searches: Search[]) =>
    new ChatService(
      model,
      new ChatTools(
        {
          execute: async (input: Search) => {
            searches.push(input);
            return { flights: [{ airline: 'Eval Air', totalPrice: PRICE, currency: 'USD', stops: 0, link: 'x' }] };
          },
        } as never,
        {
          execute: async () => ({ accommodations: [{ name: 'Eval Hotel', rating: 4.5, totalPrice: HOTEL, currency: 'USD', link: 'x' }] }),
        } as never,
      ),
    );

  const names = process.argv.slice(2);
  const cases = names.length ? CASES.filter((c) => names.includes(c.name)) : CASES;
  let passed = 0;
  let notRun = 0;
  for (const one of cases) {
    let result = await runCase(chat, one);
    const unavailable = () => result.events.find((e) => e.type === 'error' && /usage limit|unavailable/.test(e.message));
    for (let i = 1; i < RATE_LIMIT_TRIES && unavailable(); i++) {
      await new Promise((resolve) => setTimeout(resolve, RATE_LIMIT_WAIT_MS));
      result = await runCase(chat, one);
    }
    // A model that could not be reached says nothing about its decisions.
    if (unavailable()) {
      notRun++;
      console.log(`SKIP ${one.name}: the model was unavailable`);
      continue;
    }
    const failures = grade(one.expected, result.searches, result.events, [PRICE, HOTEL, PRICE + HOTEL]);
    if (failures.length === 0) passed++;
    console.log(`${failures.length ? 'FAIL' : 'ok  '} ${one.name}`);
    for (const failure of failures) console.log(`       ${failure}`);
    if (failures.length) {
      const first = result.searches[0];
      const reply = result.events.find((e) => e.type === 'message');
      if (first) console.log(`       searched: ${result.searches.length} from ${first.origin}, first ${first.destination} ${first.departureDate} (${nightsOf(first)} nights)`);
      if (reply?.type === 'message') console.log(`       reply: ${reply.text.replace(/\s+/g, ' ').slice(0, 200)}`);
    }
  }
  console.log(`\n${passed}/${cases.length - notRun} passed${notRun ? `, ${notRun} not run` : ''}`);
  process.exit(passed === cases.length ? 0 : 1);
}

main();
