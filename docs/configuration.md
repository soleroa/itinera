# Configuration

Backend variables (`backend/.env`):

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `SERPAPI_KEY` | Yes | — | Accommodation search |
| `GOOGLE_MAPS_API_KEY` | For itineraries | — | Google Places + Routes |
| `DATABASE_URL` | No | — | PostgreSQL connection string; enables saving trips on the server and share links |
| `ANTHROPIC_API_KEY` / `ANTHROPIC_MODEL` | No | — / `claude-opus-5-5` | Enables "describe your trip in words" (`POST /trips/parse`); any Claude model works, a smaller one is cheaper. Hidden without a key |
| `GROQ_API_KEY` / `GROQ_MODEL` | No | — / `openai/gpt-oss-120b` | Enables the chat (`POST /trips/chat`); the model must support tool use |
| `POSTHOG_KEY` / `POSTHOG_HOST` | No | — / `https://us.i.posthog.com` | Server analytics; off without a key |
| `PORT` | No | `3001` | Server port |
| `SERPAPI_BASE_URL` | No | `https://serpapi.com/search.json` | SerpApi endpoint |
| `CORS_ORIGIN` | No | any origin | Comma-separated allowlist of frontend origins |
| `TRUST_PROXY` | No | off | Set (e.g. `1`) behind a reverse proxy so rate limits see real client IPs |
| `RATE_LIMIT_MAX` / `RATE_LIMIT_TTL_MS` | No | `30` / `60000` | Requests per IP per window (HTTP 429 beyond it) |
| `HTTP_TIMEOUT_MS` | No | `15000` | Ceiling for each outside API call |

Frontend (`frontend/.env`, all optional): `VITE_API_URL` and `VITE_TRIPS_URL` to
point at another backend, and `VITE_POSTHOG_KEY` for analytics. See
[frontend/README.md](../frontend/README.md).
