# Itinera

**Itinerary-first trip planner: the budget is a constraint, not the headline.**

[![CI](https://github.com/soleroa/itinera/actions/workflows/ci.yml/badge.svg)](https://github.com/soleroa/itinera/actions/workflows/ci.yml)

[![Itinera demo: Buenos Aires to Bariloche, from the form to the day-by-day itinerary](docs/demo.gif)](docs/demo.mp4)

<sub>Demo: Buenos Aires → Bariloche, 2 travelers, $2,500 budget, recorded against the live APIs. [Full-quality video](docs/demo.mp4).</sub>

Itinerary planner. Tell it where you are going, when and with what budget, and it plans
the whole trip **day by day**: the places to see, in a sensible order, and exactly how to
get between them. It also finds **real flights and a hotel** that fit your budget in USD.

Enter an origin, one or several destination cities, dates, number of travelers and a budget.
Itinera returns up to three flight + accommodation combinations (cheapest, balanced and
best), plus lists of flights and stays to mix and match; you pick, and it builds the
itinerary from your hotel in each city. If the budget falls short, it still shows the
closest options, tells you by how much you are over and suggests cheaper variants.

> **Status:** work in progress. Budget-aware combination search, multi-city trips and the
> day-by-day itinerary are implemented. They have been run against the live APIs for a
> handful of destinations only (Bariloche, Mendoza, Rosario, Ushuaia and a Rome → Florence →
> Venice trip); see the [Roadmap](#roadmap).

## What it does today

- **Describe the trip in words** (optional, needs an Anthropic key): "a week in Italy in May for two,
  around 4000 dollars, flying from Buenos Aires" fills the form in. A Claude model only *reads* the
  sentence; what it returns is validated in code, shown in the form for the traveler to review, and
  the search, prices, budget and itinerary are computed exactly as before. Without a key the box
  is simply not shown.

- **Pick what you need**: the full trip (flight, stay and the days), **only flights** or
  **only stays**. Flights-only needs no hotel searches and stays-only needs no origin; the
  days are planned only for the full trip. The budget is checked against what you asked for.

- Builds a **day-by-day itinerary**: places are suggested from Google Places'
  top-rated attractions for the destination (or typed by you). Suggestions are filtered
  in code: no agencies or stations, rating of 4.0+ with at least 50 reviews, and no repeats
  of the same spot. They are grouped by proximity
  into days, and ordered starting from your hotel. Each leg shows how to get there by
  public transport (Google Routes), falling back to walking or driving when there is
  no transit data. A place far from the rest is accepted but flagged with a warning.
- **Recommendations by interest**: not sure where to go? The places step starts you off with
  the top-rated ones and offers more, which you add with a click. Pick an interest (beaches,
  museums, history, nature, food, nightlife) to get Google Places' best of that kind for the city.
- The destination and origin fields are search boxes with suggestions from Google Places,
  like a flight search. Typing a country (e.g. "Italia") is accepted, but since flights and
  daily routes need a city, it offers its main cities (Rome, Florence...) to add, from a
  fixed list (about 30 countries; for any other, search the cities yourself).
- **Multi-city trips** (up to 4 cities, e.g. Rome → Florence → Venice): pick a country and
  it suggests its main cities, or search any city. You set the nights in each one (split
  evenly by default). Flights go **into the first city and out of the last** (priced as two
  one-way searches), each city gets its own stay, and the way between cities (train/bus,
  else driving) comes from Google Routes. Transfers are shown but **not** in the budget.
- Offers up to 8 flights and 8 stays per city to mix and match, with one recommended in
  each list, computed in code (best quality for the price within your budget).
- Shows the options even when over budget, and saves every trip in a **My trips** panel.
  Trips live in your browser and, when the server has a PostgreSQL database, are also stored
  there: a **Share link** button gives a read-only link anyone can open (see
  [Sharing](#sharing-trips)).
- Searches round-trip flights (Google Flights) and accommodation (Google Hotels,
  via SerpApi) with real prices.
- Verifies in code that flight + accommodation fit your USD budget, and offers up to
  three combinations: **cheapest**, **balanced** (best quality-to-price ratio) and
  **best** (highest quality within the budget).
- If the budget falls short: reports the shortfall and tries alternatives (one or
  two fewer nights, or traveling one week later), capped at 3 extra searches. With several
  cities only "one week later" is tried, since each attempt needs one stay search per city.
- Always states that the budget covers **flight and accommodation only**: food,
  tickets and local transport are not included.

## How it works

```
Form (React)
   │  POST /trips/options  { scope?, origin, destination, stops?, departure, returnDate, travelers, maxBudget }
   ▼
TripPlannerService (NestJS)
   ├─ FlightsTool        → Google Flights (fli-js)      ┐ in parallel
   ├─ AccommodationTool  → Google Hotels (SerpApi), one  ┘ search per city
   └─ combinations.ts    → builds flight + one-stay-per-city combinations, filters by
                           budget, picks cheapest / balanced / best and a recommendation

Chosen option → POST /trips/places/suggest   (Google Places' top attractions)
              → POST /trips/itinerary        (per city: code clusters and orders; Google Routes times each leg)
              → POST /trips/transfer         (between cities: train/bus, else driving)
```

**Core design decision:** anything verifiable is computed by code, not by a
language model. The only LLM in the app reads the traveler's own sentence into form fields
(`POST /trips/parse`); it never touches prices, budgets, places or routes. Sums, the budget filter,
the grouping of places into days and their order are deterministic and run on the prices and
places the APIs return. (The project started as a ReAct agent on a local `qwen3:8b`; a small model
added badly, invented prices and proposed namesake places in other cities, so that agent was
removed. It is still in the git history.) Details in [backend/README.md](backend/README.md).

## Sharing trips

With `DATABASE_URL` set, every saved trip is mirrored in PostgreSQL. There are no accounts yet, so
two secrets stand in for them: the trip's **id** (an unguessable UUID, the share link
`/?t=<id>`) lets anyone *view* it read-only, and a random **edit key** (kept in the owner's
browser, only its hash is stored) is needed to change or delete it. Whoever opens a link can
"Save to My trips" to keep their own copy. Without a database nothing changes: trips stay in
the browser and the Share button simply does not appear.

## Structure

```
itinera/
├── backend/    → NestJS API: deterministic planner, itinerary and saved trips (PostgreSQL)
├── frontend/   → React + Vite + Tailwind UI (guided form and results)
└── docker-compose.yml  → local PostgreSQL for development
```

## Running it

### Requirements

- **Node.js >= 22.12** (the flights package is ESM and loaded with `require(esm)`); `.nvmrc` pins 22, so `nvm use` is enough.
- A **SerpApi API key** ([serpapi.com](https://serpapi.com/manage-api-key); the
  free plan has a monthly search quota). Each combination search uses one hotel
  search, plus up to three more when trying alternatives.
- A **Google Maps Platform API key** with *Places API (New)* and *Routes API*
  enabled, only for the day-by-day itinerary. Without it, flight and hotel search
  still works.

### 1. Backend

```bash
cd backend
cp .env.example .env      # fill in SERPAPI_KEY
npm install
npm run start:dev         # http://localhost:3001
```

#### Optional: PostgreSQL (saved trips and share links)

```bash
docker compose up -d      # PostgreSQL on localhost:5432
# in backend/.env:
# DATABASE_URL=postgres://itinera:itinera@localhost:5432/itinera
```

The backend creates its tables on startup (`backend/migrations/*.sql`). Skip this and the app runs
exactly as before, with trips saved in the browser only.

### 2. Frontend

```bash
cd frontend
npm install
npm run dev               # http://localhost:5173
```

In development, Vite forwards `/trips` to the backend at
`localhost:3001`, so no further configuration is needed.

### Trying the API directly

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

### Tests

```bash
cd backend && npm test        # 150+ tests: unit plus end-to-end over HTTP (Node's built-in runner)
cd backend && npm run lint    # oxlint
cd frontend && npm test       # 70 tests: client code, hooks and components (Vitest + Testing Library)
cd frontend && npm run test:e2e  # 6 browser tests (Playwright, Chromium): the whole flow in the real UI
cd frontend && npm run lint   # oxlint; `npm run build` also type-checks
```

The end-to-end tests ([backend/src/e2e](backend/src/e2e)) start the real NestJS app on a free port
and call it over HTTP: validation, rate limiting, analytics and the whole share-link life cycle
(create, read, edit, delete) run for real. Only Google, SerpApi and PostgreSQL are replaced by
fakes, so they need no keys, no network and no database.

The same checks run on every push and pull request through GitHub Actions
([ci.yml](.github/workflows/ci.yml)), together with `npm audit` on the production dependencies of
both projects (high or critical advisories fail the build). Dependabot opens a weekly pull request
per folder for outdated dependencies ([dependabot.yml](.github/dependabot.yml)).

The browser tests ([frontend/e2e](frontend/e2e)) drive the real UI in Chromium against the real
backend, started on their own ports with canned Google and SerpApi answers
([server.ts](backend/src/e2e/server.ts)): planning a trip from the form to the day-by-day itinerary,
going over budget, stays only, picking a country's cities, and sharing a trip by link with a second
browser. The first time, run `npx playwright install chromium` in `frontend/`.

## Configuration

Backend variables (`backend/.env`):

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `SERPAPI_KEY` | Yes | — | Accommodation search |
| `GOOGLE_MAPS_API_KEY` | For itineraries | — | Google Places + Routes |
| `DATABASE_URL` | No | — | PostgreSQL connection string; enables saving trips on the server and share links |
| `ANTHROPIC_API_KEY` / `ANTHROPIC_MODEL` | No | — / `claude-opus-5-5` | Enables "describe your trip in words" (`POST /trips/parse`); any Claude model works, a smaller one is cheaper. Hidden without a key |
| `POSTHOG_KEY` / `POSTHOG_HOST` | No | — / `https://us.i.posthog.com` | Server analytics; off without a key |
| `PORT` | No | `3001` | Server port |
| `SERPAPI_BASE_URL` | No | `https://serpapi.com/search.json` | SerpApi endpoint |
| `CORS_ORIGIN` | No | any origin | Comma-separated allowlist of frontend origins |
| `TRUST_PROXY` | No | off | Set (e.g. `1`) behind a reverse proxy so rate limits see real client IPs |
| `RATE_LIMIT_MAX` / `RATE_LIMIT_TTL_MS` | No | `30` / `60000` | Requests per IP per window (HTTP 429 beyond it) |
| `HTTP_TIMEOUT_MS` | No | `15000` | Ceiling for each outside API call |

Frontend (`frontend/.env`, all optional): `VITE_API_URL` and `VITE_TRIPS_URL` to
point at another backend, and `VITE_POSTHOG_KEY` for analytics. See
[frontend/README.md](frontend/README.md).

## Known limitations

- **Flights come from unofficial scraping.** Data from Google Flights is read
  through [fli-js](backend/vendor/fli-js/VENDORED.md), with no API key. It can
  break if Google changes its format, and its use may not be allowed by Google's
  terms of service: this is a personal/educational project, not meant for
  commercial production use.
- **Several cities.** The way out and the way back are two one-way searches added up. The
  recommended trip uses the cheapest return; under "Pick your own flight and stay" you can
  choose any of the five cheapest returns and the total updates. Transfers between cities are shown
  but not in the budget, and are planned for a daytime departure tomorrow, so real
  schedules may differ.
- **No accounts.** Without a database, saved trips live in your browser (localStorage) and
  disappear if you clear the site's data. With one, a trip can be shared by link, but there is
  still no login: your list of trips is per browser, and whoever has a trip's link can read it
  (the edit key never leaves the owner's browser, so they cannot change it). Lose the browser's
  data and you lose the edit key, though the link keeps working.
- **Cost per search.** SerpApi limits searches per plan, and one itinerary makes
  roughly 20–25 Google Routes calls. To contain it, the backend rate-limits each IP and
  caches Places, Routes and hotel results **in memory** (lost on restart, not shared
  between instances). There are no user accounts, so limits are per IP, not per user.
- **Transit coverage.** Google has no public transport data in some cities; those
  legs fall back to walking or driving and are labelled as such.
- **Airports:** the most searched Argentine cities and the main international ones
  (`backend/src/tools/airports.ts`) are resolved by hand; anything else relies on fli-js's
  airport search, which confuses namesakes (it finds Athens, Georgia for "Athens"). The suggestions box
  therefore sends a namesake city with its country ("Córdoba, Spain"), and the airports of the
  most common namesakes (Córdoba, Athens, Venice, Valencia, Santiago, San José...) are chosen by
  that country. A namesake outside that list still goes to fli-js's search, and a plain
  "Córdoba" typed by hand means the Argentine one.

## Roadmap

- [x] Day-by-day itinerary with proximity clustering and nearest-neighbor ordering in code.
- [x] Local transport with Google Routes (`TRANSIT`), falling back to walking or driving.
- [ ] Verify the itinerary against the live Google APIs in more cities, including ones
  with poor public transport coverage, and multi-city trips outside Italy.
- [x] PostgreSQL for saved trips, with read-only share links.
- [ ] Accounts, so a user's trips follow them to any device (the database is ready for it).
- [x] Fix homonymous airports (Athens, Georgia vs. Athens, Greece; Córdoba, Spain vs. Argentina)
  by passing the suggestion's country along instead of just the city name.
- [x] Let the user choose the return flight on multi-city trips (up to five returns per flight, the cheapest preselected)
  and include the transfers between cities in the budget.
- [x] In-memory caching of Places/Routes/hotel results, per-IP rate limiting and timeouts on every outside call.
- [x] CI (GitHub Actions): backend build + tests, frontend lint + build.
- [ ] Shared cache (e.g. Redis) and per-user limits once there are accounts.
- [x] Frontend tests and end-to-end tests of the controllers.
- [x] Browser tests (Playwright) of the whole flow against the real UI.

## Contributing

Itinera is open source and contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) first
(the one design rule: everything verifiable is computed by code, never by a model). Please report
security problems privately, as described in [SECURITY.md](SECURITY.md). Everyone taking part follows
the [Code of Conduct](CODE_OF_CONDUCT.md).

## License

[MIT](LICENSE). `backend/vendor/fli-js` is also MIT (see its own `LICENSE`).
