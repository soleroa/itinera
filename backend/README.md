# Itinera — backend

Itinera's API: it searches real flights and accommodation, builds combinations that fit the
budget (`POST /trips/options`), plans the days of each city (`/trips/itinerary`) and stores trips
so they can be shared by link (`/trips/saved`). It **uses no LLM**: everything is computed by code
from what Google Flights, Google Hotels (SerpApi) and Google Maps return. The one model in the
app only reads a traveler's sentence into form fields (`POST /trips/parse`, optional).

The frontend (React + Vite + Tailwind) lives in `../frontend` — see
[frontend/README.md](../frontend/README.md).

## Stack

- **NestJS + TypeScript** (strict), Node >= 22.12
- **PostgreSQL** (optional) for saved trips; **Google Places/Routes**, **SerpApi** and **fli-js**
  (Google Flights) for the data

## Architecture

### The planner (`src/planner/`)

Principle: **anything verifiable is computed by code**, not by a model. A small LLM adds badly and
invents prices (the project began as an agent on a local `qwen3:8b`, since removed), so the budget is
checked against the real prices from the APIs. All amounts are in USD.

| File | Responsibility |
|---|---|
| `trip-planner.service.ts` | Validates the request (a `scope` of `full` (default), `flights` or `stays`, which skips the searches and the origin that are not needed; one destination or several `stops` whose nights add up to the trip), searches flights and one hotel list per city in parallel and decides the status (`ok` / `over_budget`). With several cities the flights are open-jaw: into the first city, out of the last. When over budget it still returns the closest options, and tries up to 3 alternatives (one or two fewer nights, one week later; only the week shift with several cities) |
| `combinations.ts` | Pure functions: every flight + one-stay-per-city combination, selection of **cheapest** (lowest total), **balanced** (best quality/price) and **best** (highest quality), and `buildChoices`: the lists of flights and stays offered (8 each) with one recommended in each. Quality = average stay quality (rating + 0.3 × stars) − 0.5 × stops |
| `planner.controller.ts` | `POST /trips/options` |

The planner calls `FlightsTool` and `AccommodationTool` directly (`ToolsModule`).

### The itinerary (`src/itinerary/`)

Same principle: grouping, ordering and timing are computed by code, and every place comes
from Google Places, so nothing is invented. (An earlier version asked a local LLM to
propose places; it returned namesakes in other cities and non-attractions such
as bus stops, so suggestions come straight from Google's ranking.)

| File | Responsibility |
|---|---|
| `geo.ts` | Pure functions: haversine distance, `clusterIntoDays` (deterministic k-means with a per-day capacity) and `nearestNeighborOrder` |
| `google-maps.client.ts` | Google Places (New) text search and Routes `computeRoutes`. Places often ranks a different place first (e.g. "Cerro Catedral, Bariloche" returned Cerro Leon), so it asks for 5 results and `pickBestMatch` chooses the one whose name matches |
| `place-suggester.service.ts` | Suggests a destination's top-rated tourist attractions from Google Places |
| `interests.ts` | The interests a traveler can pick (beaches, museums, history, nature, food, nightlife) and the Google Places text search each one becomes. `POST /trips/places/suggest` takes an optional `interest`; anything else is a 400 |
| `attractions.ts` | Pure `selectAttractions`: drops agencies and stations, places rated under 4.0 or with fewer than 50 reviews, and repeats of the same spot; keeps Google's order |
| `itinerary.service.ts` | Locates the hotel and places, splits them into days, orders each day from the hotel and times every leg. Tries `TRANSIT`, then `WALK` (or `DRIVE` when the walk is over 30 min and driving is faster); legs over 30 min add a warning but the place is kept. A leg with no route at all stays `null` rather than being invented. `transfer` links two cities of a multi-city trip: `TRANSIT`, then `DRIVE`, never walking, planned for tomorrow at 09:00 UTC |
| `itinerary.controller.ts` | `GET /trips/places/autocomplete?q=` (suggestions for the destination and origin fields: cities, regions and countries, each with a `kind`; biased toward Argentina but not restricted to it), `POST /trips/places/suggest`, `POST /trips/transfer` (`{from, to}`), `POST /trips/itinerary` |

### Describing a trip in words (`src/trip-parser/`)

`POST /trips/parse {text}` turns "a week in Italy in May for two, 4000 dollars, from Buenos Aires"
into the fields of the search form. It is the only place a model is used, and the model **only reads**:

| Piece | Responsibility |
|---|---|
| `trip-parser.schema.ts` | The Zod schema of the answer; every field the text does not state is `null`, so nothing is invented |
| `trip-parser.service.ts` | One Messages call (`@anthropic-ai/sdk`, structured output through `output_config.format`, effort `low`, the server-side refusal fallback on). A refusal or an answer that is not a trip is a 422; an API failure is a 502 that does not leak its message; no key is a 503 |
| `sanitize.ts` | Pure code that distrusts the answer: dates must exist and not be in the past, the return after the departure, travelers 1-9, a positive budget, at most four distinct cities, nights per city only if they add up |
| `trip-parser.controller.ts` | `GET /trips/parse` (`{enabled}`, so the frontend can hide the box) and `POST /trips/parse`, 10 per minute per IP because each call costs a model request. Text is 8-600 characters |

The result only *prefills* the form: the traveler reviews every field and `POST /trips/options`
validates the request again as always. The system prompt tells the model the text is data, not
instructions. `ANTHROPIC_MODEL` picks the model (default `claude-opus-5-5`); credentials come from
`ANTHROPIC_API_KEY` (or `ANTHROPIC_AUTH_TOKEN`); the feature is on only when one of them is set.

### Saved trips and the database (`src/saved-trips/`, `src/database/`, `migrations/`)

PostgreSQL is optional. Without `DATABASE_URL` the pool is `null`, the saved-trips endpoints answer
503 and the frontend keeps working from the browser's localStorage.

| Piece | Responsibility |
|---|---|
| `database/database.module.ts` | Global `pg` pool from `DATABASE_URL` (or `null`) and the migrations at startup |
| `database/migrate.ts` | Forward-only runner: applies each `migrations/NNN_*.sql` once, in its own transaction, under an advisory lock so several instances do not collide; recorded in `schema_migrations` |
| `saved-trips.store.ts` | The `SavedTripsStore` interface and its Postgres implementation (parameterised queries; the trip is one `jsonb` column, so its shape can change without migrations) |
| `saved-trips.service.ts` | Creates a trip with a random UUID and a random edit key (only the SHA-256 of the key is stored, compared in constant time). Reading needs only the id; changing or deleting needs the key |
| `saved-trips.validation.ts` | Shape checks and a 400 kB size cap per trip |
| `saved-trips.controller.ts` | `POST /trips/saved` (returns `{id, editKey}` once; 10 per minute per IP), `GET /trips/saved/:id`, `PUT /trips/saved/:id` (`X-Edit-Key`, body `{plan}`) and `DELETE /trips/saved/:id` (`X-Edit-Key`). Ids that are not UUIDs are a 400 |

The service only depends on the store interface, so its tests use an in-memory store and the
whole suite runs without a database.

### Protection against cost and abuse (`src/common/`, `app.module.ts`, `main.ts`)

Every call to Google Maps or SerpApi costs quota or money, so the API is defended in layers:

| Piece | What it does |
|---|---|
| `common/http.ts` | `fetchWithTimeout`: aborts any outside call after `HTTP_TIMEOUT_MS` (default 15 s). Flights searches (fli-js takes no abort signal) are raced against a timer in `flights.tool.ts` |
| `common/ttl-cache.ts` | In-memory cache with a TTL and a size cap; concurrent identical calls share one request and failures are never cached. Used for hotels (30 min), autocomplete (1 h), places and attractions (24 h) and routes (1 h). Lost on restart and not shared between instances |
| `common/validation.ts` | `cleanText`, `requireText`, `asObject`: bad input (non-text fields, oversized text, non-object bodies) answers 400 instead of crashing. The planner also caps travelers (9) and trip length (30 nights) |
| `app.module.ts` | `@nestjs/throttler` limits each IP (`RATE_LIMIT_MAX` per `RATE_LIMIT_TTL_MS`, default 30 per minute, HTTP 429 beyond). |
| `app.setup.ts` | What `main.ts` and the end-to-end tests share: `helmet` security headers, a 1 MB JSON limit, the `CORS_ORIGIN` allowlist (any origin when unset) and `TRUST_PROXY` for rate limits behind a reverse proxy. `missingConfig` lists, as warnings at boot, what the environment lacks (keys, database, CORS) |

## Folder structure

```
backend/
├── src/
│   ├── main.ts                    → bootstrap, listens on PORT (default 3001)
│   ├── app.module.ts              → root module
│   ├── common/                    → http timeouts, TTL cache, input validation
│   ├── planner/
│   │   ├── trip-planner.service.ts → budget-aware combinations + alternatives
│   │   ├── combinations.ts        → combinations, cheapest / balanced / best, recommended choices
│   │   ├── planner.controller.ts  → POST /trips/options
│   │   └── planner.module.ts
│   ├── trip-parser/               → describe a trip in words: schema, sanitizing, Claude call
│   ├── itinerary/
│   │   ├── geo.ts                 → distance, clustering by day, nearest-neighbor order
│   │   ├── google-maps.client.ts  → Places + Routes
│   │   ├── place-suggester.service.ts → top attractions from Google Places
│   │   ├── attractions.ts         → filters and de-duplicates the suggested places
│   │   ├── itinerary.service.ts   → days, legs and warnings
│   │   ├── itinerary.controller.ts → /trips/places/*, /trips/transfer, /trips/itinerary
│   │   └── itinerary.module.ts
│   └── tools/
│       ├── accommodation.tool.ts  → accommodation search, real Google Hotels prices
│       ├── serpapi-hotels-client.ts → SerpApi client (google_hotels engine)
│       ├── flights.tool.ts        → flights search via Google Flights (fli-js); round trip or open-jaw
│       ├── airports.ts            → hand-picked airports for international cities (fli-js confuses namesakes)
│       └── tools.module.ts
└── vendor/
    └── fli-js/                    → vendored fli-js build (see VENDORED.md)
```

## Running it

Requires Node >= 22.12.

```bash
cp .env.example .env     # fill in SERPAPI_KEY
npm install
npm run start:dev        # http://localhost:3001, with watch
```

Environment variables:

| Variable | Default | Purpose |
|---|---|---|
| `SERPAPI_KEY` | — | **Required.** Accommodation. Get one at [serpapi.com](https://serpapi.com/manage-api-key) (free plan with a monthly quota) |
| `GOOGLE_MAPS_API_KEY` | — | Required for the itinerary: Places API (New) + Routes API |
| `ANTHROPIC_API_KEY` | — | Optional: enables `POST /trips/parse`. Without it the endpoint answers 503 |
| `ANTHROPIC_MODEL` | `claude-opus-5-5` | Which Claude model reads the sentence |
| `POSTHOG_KEY` / `POSTHOG_HOST` | — / `https://us.i.posthog.com` | Optional server analytics (`src/analytics/`) |
| `PORT` | `3001` | Server port |
| `SERPAPI_BASE_URL` | `https://serpapi.com/search.json` | SerpApi endpoint |
| `DATABASE_URL` | none | PostgreSQL connection string; without it trips are not saved on the server |
| `DATABASE_POOL_MAX` | `10` | Connections in the pool |
| `CORS_ORIGIN` | any origin | Comma-separated allowlist |
| `TRUST_PROXY` | off | Set behind a reverse proxy |
| `RATE_LIMIT_MAX` / `RATE_LIMIT_TTL_MS` | `30` / `60000` | Per-IP rate limit |
| `HTTP_TIMEOUT_MS` | `15000` | Timeout for each outside call |

Without `SERPAPI_KEY`, accommodation search fails (there is no placeholder data).
Each search uses one from the SerpApi quota.

### Running the tests

```bash
npm test        # compiles to .test-dist/ and runs node --test on *.spec.ts
npm run lint    # oxlint (correctness rules)
```

### Trying the planner

```bash
curl -X POST http://localhost:3001/trips/options \
  -H 'Content-Type: application/json' \
  -d '{"origin":"Buenos Aires","destination":"Bariloche","departure":"2026-12-15","returnDate":"2026-12-22","travelers":2,"maxBudget":2500}'
```

For several cities send `stops` (the nights must add up to the trip length):

```bash
curl -X POST http://localhost:3001/trips/options \
  -H 'Content-Type: application/json' \
  -d '{"origin":"Buenos Aires","destination":"Rome","stops":[{"city":"Rome","nights":4},{"city":"Florence","nights":3},{"city":"Venice","nights":3}],"departure":"2027-05-10","returnDate":"2027-05-20","travelers":2,"maxBudget":9000}'
```

### Trying the itinerary

Needs `GOOGLE_MAPS_API_KEY`. Suggested places for a destination:

```bash
curl -X POST http://localhost:3001/trips/places/suggest \
  -H 'Content-Type: application/json' -d '{"destination":"Bariloche","count":8}'
```

The itinerary itself:

```bash
curl -X POST http://localhost:3001/trips/itinerary \
  -H 'Content-Type: application/json' \
  -d '{"destination":"Bariloche","hotel":"Hotel Edelweiss","days":3,"places":["Cerro Campanario","Cerro Catedral","Centro Cívico"]}'
```

## Current status

**Done:**
- Day-by-day itinerary (`POST /trips/itinerary`, `POST /trips/places/suggest`):
  places grouped by proximity, ordered from the hotel, each leg timed with Google
  Routes. Logic is unit-tested with a fake Google client and run against the live
  Places and Routes APIs (Bariloche, Mendoza)
- Unit tests (`npm test`, Node's built-in runner, run in CI): combinations, geometry,
  attractions, airports, itinerary, validation, cache, timeouts and the Google Maps and
  SerpApi clients against a mocked `fetch`
- Timeouts, in-memory caching, per-IP rate limiting, input validation
- Deterministic planner (`POST /trips/options`): flight + accommodation
  combinations within a USD budget, cheaper alternatives and a notice of what the
  budget does not cover
- Flights search via Google Flights with
  [fli-js](vendor/fli-js/VENDORED.md): no API key, city → airports, one-way or
  round trip. It is unofficial scraping: it can break if Google changes its format
- Accommodation search via Google Hotels with
  [SerpApi](https://serpapi.com): real prices and availability, with a link to
  each property's site

**Pending:**
- Try the itinerary against the live Google APIs in more cities
- Caching and per-user limits to control API costs
