# Security policy

## Reporting a vulnerability

Please **do not open a public issue** for security problems. Use GitHub's private reporting:
the **Security** tab of this repository, then **Report a vulnerability**.

Include what you found, how to reproduce it, and the impact you see. This is a volunteer-run open
source project: expect a first reply within about a week, and a fix or a clear answer afterwards.

## Scope

In scope: the backend API (`backend/`), the web app (`frontend/`), the saved and shared trips
mechanism (trip ids and edit keys), and rate limiting.

Out of scope: vulnerabilities in third-party services (Google Maps Platform, SerpApi, Anthropic,
Groq, Langfuse, PostHog) or in a deployment you configured yourself.

## Good to know if you self-host

- Itinera has no accounts. A trip's id (UUID) lets anyone view it; a random edit key, of which only
  the SHA-256 hash is stored, is needed to edit or delete it.
- Set `CORS_ORIGIN` to your site, and `TRUST_PROXY` if you run behind a reverse proxy, so rate
  limits see real client IPs. The server warns at boot about missing configuration.
- Keep API keys in `.env` (gitignored) or your platform's secret store, never in the repository.
- Calls to paid APIs are rate limited per IP, but a public instance still spends your quota:
  watch your provider dashboards.
