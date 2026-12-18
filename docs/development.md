# Development

#### Requirements

- **Node.js >= 22.12** (the flights package is ESM and loaded with `require(esm)`); `.nvmrc` pins the exact version CI uses, so `nvm install` is enough.
- A **SerpApi API key** ([serpapi.com](https://serpapi.com/manage-api-key); the
  free plan has a monthly search quota). Each combination search uses one hotel
  search, plus up to three more when trying alternatives.
- A **Google Maps Platform API key** with *Places API (New)* and *Routes API*
  enabled, only for the day-by-day itinerary. Without it, flight and hotel search
  still works.

#### 1. Backend

```bash
cd backend
cp .env.example .env      # fill in SERPAPI_KEY
npm install
npm run start:dev         # http://localhost:3001
```

##### Optional: PostgreSQL (saved trips and share links)

```bash
docker compose up -d      # PostgreSQL on localhost:5432
## in backend/.env:
## DATABASE_URL=postgres://itinera:itinera@localhost:5432/itinera
```

The backend creates its tables on startup (`backend/migrations/*.sql`). Skip this and the app runs
exactly as before, with trips saved in the browser only.

#### 2. Frontend

```bash
cd frontend
npm install
npm run dev               # http://localhost:5173
```

In development, Vite forwards `/trips` to the backend at
`localhost:3001`, so no further configuration is needed.

#### Trying the API directly

```bash
curl -X POST http://localhost:3001/trips/options \
  -H 'Content-Type: application/json' \
  -d '{
    "origin": "Buenos Aires",
    "destination": "Bariloche",
    "departure": "2026-12-15",
    "returnDate": "2026-12-22",
    "travelers": 2,
    "maxBudget": 2500
  }'
```

For several cities, send `stops` instead (the nights must add up to the trip length):
`"stops": [{"city": "Rome", "nights": 4}, {"city": "Florence", "nights": 3}]`.

The response includes `status` (`ok` or `over_budget`), the `options` with their
USD total and, when over budget, `shortfall` and `alternatives`. All amounts are
in USD.

#### Tests

```bash
cd backend && npm test        # 150+ tests: unit plus end-to-end over HTTP (Node's built-in runner)
cd backend && npm run lint    # oxlint
cd frontend && npm test       # 70 tests: client code, hooks and components (Vitest + Testing Library)
cd frontend && npm run test:e2e  # 6 browser tests (Playwright, Chromium): the whole flow in the real UI
cd frontend && npm run lint   # oxlint; `npm run build` also type-checks
```

#### Chat evals

The tests use a scripted model, so they cannot tell whether the real one understands a traveler.
`cd backend && npm run eval:chat` runs the phrases in [cases.ts](../backend/src/chat/evals/cases.ts)
against Groq (it needs `GROQ_API_KEY`) with made-up flights and hotels, and checks what was searched:
dates, travelers, nights, cities and that no price in the reply is invented. It spends no SerpApi
quota. Run it after changing the prompt, a tool or the model; name cases to run only those
(`npm run eval:chat -- snow-july`). Free Groq plans are rate limited, so a full run can take minutes.

`npm run eval:chat:judge` also scores how each reply is worded with [DeepEval](https://deepeval.com):
language, whether it proposes instead of interrogating, whether its details come from the results,
and, when nothing was searched, whether it is honest about it. The criteria are in
[judge.ts](../backend/src/chat/evals/judge.ts). The judge is a model too (`EVAL_JUDGE_MODEL`, the
chat's default otherwise), so read its reason before trusting a failure. It costs about three more
model calls per case. With Langfuse keys set, eval runs are traced under the `eval` environment.

The end-to-end tests ([backend/src/e2e](../backend/src/e2e)) start the real NestJS app on a free port
and call it over HTTP: validation, rate limiting, analytics and the whole share-link life cycle
(create, read, edit, delete) run for real. Only Google, SerpApi and PostgreSQL are replaced by
fakes, so they need no keys, no network and no database.

The same checks run on every push and pull request through GitHub Actions
([ci.yml](../.github/workflows/ci.yml)), together with type checking and `npm audit` on all dependencies of
both projects (high or critical advisories fail the build). Dependabot opens a weekly pull request
per folder for outdated dependencies ([dependabot.yml](../.github/dependabot.yml)).

The browser tests ([frontend/e2e](../frontend/e2e)) drive the real UI in Chromium against the real
backend, started on their own ports with canned Google and SerpApi answers
([server.ts](../backend/src/e2e/server.ts)): planning a trip from the form to the day-by-day itinerary,
going over budget, stays only, picking a country's cities, and sharing a trip by link with a second
browser. The first time, run `npx playwright install chromium` in `frontend/`.
