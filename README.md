<h1 align="center">Itinera</h1>

<p align="center"><b>An open source trip planner that starts from the itinerary, not the price.</b><br>
Tell it where, when and with what budget. It plans the trip day by day and finds real flights and a hotel that fit.</p>

<p align="center">
  <a href="https://github.com/soleroa/itinera/actions/workflows/ci.yml"><img src="https://github.com/soleroa/itinera/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT license"></a>
  <img src="https://img.shields.io/badge/node-%3E%3D22.12-339933.svg" alt="Node >= 22.12">
  <a href="CONTRIBUTING.md"><img src="https://img.shields.io/badge/PRs-welcome-brightgreen.svg" alt="PRs welcome"></a>
</p>

[![Itinera demo: Buenos Aires to Bariloche, from the form to the day-by-day itinerary](docs/demo.gif)](docs/demo.mp4)

<sub>Buenos Aires → Bariloche, 2 travelers, $2,500 budget, recorded against the live APIs. [Full-quality video](docs/demo.mp4).</sub>

> **Status:** work in progress. It has been run against the live APIs for a handful of destinations
> (Bariloche, Mendoza, Rosario, Ushuaia, and a Rome → Florence → Venice trip). Feedback and bug
> reports from other cities are very welcome.

## Why Itinera

Most trip tools start from a price list. Itinera starts from the trip: you give an origin, one or
several cities, dates, travelers and a budget, and it returns:

- up to **three flight + stay combinations** (cheapest, balanced, best), plus lists to mix and match;
- a **day-by-day itinerary** from your hotel: top-rated places grouped by proximity, in a sensible
  order, with how to get between them by public transport;
- if you are over budget, **by how much**, and cheaper variants.

**Design rule: anything verifiable is computed by code, never by a language model.** Prices, sums,
the budget filter, the grouping of places into days and their order are deterministic. The only model
calls are optional: one reads a sentence like "a week in Italy in May for two" into form fields, which
you review before anything is searched; in the chat, a model only picks which search to run, and the
prices on screen come straight from the search. (The project began as a ReAct agent on a small local model;
it invented prices and namesake places, so it was removed.)

More in [docs/features.md](docs/features.md).

## Quick start

You need **Node.js >= 22.12** (`nvm use` reads `.nvmrc`) and two API keys:
[SerpApi](https://serpapi.com/manage-api-key) for hotels (the free plan is enough to try it) and a
[Google Maps Platform](https://console.cloud.google.com/) key with *Places API (New)* and
*Routes API* for the itinerary. Flights need no key.

```bash
git clone https://github.com/soleroa/itinera.git && cd itinera

# terminal 1: API on http://localhost:3001
cd backend
cp .env.example .env        # add SERPAPI_KEY and GOOGLE_MAPS_API_KEY
npm install
npm run start:dev

# terminal 2: web app on http://localhost:5173
cd frontend
npm install
npm run dev
```

Open http://localhost:5173. Optional extras: `docker compose up -d` starts a local PostgreSQL for
saved trips and share links (set `DATABASE_URL`), and `ANTHROPIC_API_KEY` turns on "describe your
trip in words", and `GROQ_API_KEY` the chat. All settings are in [docs/configuration.md](docs/configuration.md).

The tests need no keys, no network and no database:

```bash
cd backend  && npm test
cd frontend && npm test
```

More commands (API examples, browser tests, lint) in [docs/development.md](docs/development.md).

## How it works

```
Form (React)
   │  POST /trips/options   { origin, destination | stops, dates, travelers, maxBudget }
   ▼
TripPlannerService (NestJS)
   ├─ FlightsTool        → Google Flights (fli-js)                ┐ in parallel
   ├─ AccommodationTool  → Google Hotels (SerpApi), per city      ┘
   └─ combinations.ts    → budget filter; cheapest / balanced / best

Chosen option → POST /trips/places/suggest   Google Places' top attractions
              → POST /trips/itinerary        code clusters and orders; Google Routes times each leg
              → POST /trips/transfer         between cities: train/bus, else driving
```

```
backend/    NestJS API: planner, itinerary, saved trips (PostgreSQL optional)
frontend/   React + Vite + Tailwind UI
docs/       features, configuration, development, known limitations
```

Backend details: [backend/README.md](backend/README.md). Frontend: [frontend/README.md](frontend/README.md).

## Good to know

- Flight data comes from an **unofficial scraper** of Google Flights, so it can break and may not
  be allowed by Google's terms. This is a personal/educational project, not for commercial use.
- The budget covers **flight and accommodation only**, not food, tickets or local transport.
- There are **no accounts** yet; trips live in your browser, or are shared by link with a database.

Everything else: [docs/limitations.md](docs/limitations.md).

## Roadmap

- [ ] Verify itineraries against the live Google APIs in more cities, including multi-city trips outside Italy.
- [ ] Accounts, so trips follow a user to any device (the database is ready for it).
- [ ] Shared cache (e.g. Redis) and per-user limits once there are accounts.
- [ ] An assistant that adjusts a built trip ("remove the museums on day 2").

## Contributing

Contributions are welcome, from bug reports to code. Read [CONTRIBUTING.md](CONTRIBUTING.md) first.
Report security problems privately ([SECURITY.md](SECURITY.md)). Everyone taking part follows the
[Code of Conduct](CODE_OF_CONDUCT.md).

## License

[MIT](LICENSE). `backend/vendor/fli-js` is also MIT (see its own `LICENSE`).
